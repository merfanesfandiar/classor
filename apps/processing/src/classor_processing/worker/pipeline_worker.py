"""Resumable transcription pipeline worker.

The order of durable writes is deliberate:

1. Each completed audio chunk is persisted in the job's checkpoint (via the
   web internal API) before the next chunk starts.
2. The merged raw transcript is stored before correction starts.
3. The corrected transcript is stored before the job is marked ready.

If the worker is killed between any two steps, the next claim reloads the
checkpoint and skips chunks that already succeeded.
"""

from __future__ import annotations

import logging
import os
import tempfile
from dataclasses import dataclass
from typing import Any, cast

from classor_processing.config import get_settings
from classor_processing.pipeline.audio import (
    chunk_audio,
    cleanup_chunk_files,
    get_audio_duration_ms,
    merge_segments,
    normalize_audio,
)
from classor_processing.pipeline.corrector import CorrectionResult, llm_correct
from classor_processing.providers.stt import (
    Segment,
    SpeechToTextProvider,
    get_stt_provider,
)
from classor_processing.worker.web_client import (
    HttpWebClient,
    WebCallbackError,
    WebClient,
)

logger = logging.getLogger("classor.processing.worker")

CHECKPOINT_VERSION = 1

FAILURE_REASONS = {
    "AUDIO_TOO_LONG": "فایل صوتی این جلسه از حد مجاز طولانی‌تر است.",
    "TRANSCRIPTION_FAILED": "پردازش این جلسه ناموفق بود. دوباره تلاش کن.",
    "CORRECTION_FAILED": "تصحیح متن این جلسه ناموفق بود. دوباره تلاش کن.",
}


class PermanentJobError(RuntimeError):
    """A failure that retrying cannot fix."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass
class WorkerOutcome:
    status: str  # completed | cancelled | not_claimable | retry | dead_lettered
    attempt_count: int = 0
    max_attempts: int = 1
    method: str = ""
    chunks_total: int = 0
    chunks_transcribed: int = 0
    segments: int = 0
    failure_code: str = ""


def _segment_to_dict(segment: Segment) -> dict[str, Any]:
    return {
        "startMs": max(0, int(segment.start_ms)),
        "endMs": max(0, int(segment.end_ms)),
        "text": segment.text.strip(),
        "confidence": segment.confidence,
        "uncertain": bool(segment.uncertain),
    }


def _segment_from_dict(item: dict[str, Any]) -> Segment:
    confidence = item.get("confidence")
    return Segment(
        start_ms=int(item.get("startMs", 0)),
        end_ms=int(item.get("endMs", 0)),
        text=str(item.get("text", "")),
        confidence=float(confidence) if isinstance(confidence, int | float) else None,
        language=str(item.get("language", "fa")),
        uncertain=bool(item.get("uncertain", False)),
    )


def _parse_glossary(raw: object) -> list[tuple[str, list[str]]]:
    glossary: list[tuple[str, list[str]]] = []
    if not isinstance(raw, list):
        return glossary
    for entry in raw:
        if isinstance(entry, list | tuple) and len(entry) == 2:
            canonical = str(entry[0]).strip()
            mis_raw = entry[1]
            mis = (
                [str(item).strip() for item in mis_raw if str(item).strip()]
                if isinstance(mis_raw, list | tuple)
                else []
            )
            if canonical:
                glossary.append((canonical, mis))
    return glossary


def _clamp_chunk_segments(segments: list[Segment], chunk_length_ms: int) -> list[Segment]:
    """Clamp provider timestamps to the chunk window so merges stay sane."""
    clamped: list[Segment] = []
    for segment in segments:
        text = segment.text.strip()
        if not text:
            continue
        start = max(0, min(segment.start_ms, chunk_length_ms))
        end = max(start, min(segment.end_ms, chunk_length_ms))
        if end == start and start == chunk_length_ms:
            continue
        clamped.append(
            Segment(
                start_ms=start,
                end_ms=end,
                text=text,
                confidence=segment.confidence,
                language=segment.language,
                uncertain=segment.uncertain,
            )
        )
    clamped.sort(key=lambda item: (item.start_ms, item.end_ms))
    return clamped


def _load_checkpoint(raw: object) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(raw, dict):
        return {}
    chunks = raw.get("chunks")
    if not isinstance(chunks, dict):
        return {}
    result: dict[str, list[dict[str, Any]]] = {}
    for key, value in chunks.items():
        if not isinstance(key, str) or not isinstance(value, list):
            continue
        items: list[dict[str, Any]] = []
        for entry in value:
            if isinstance(entry, dict):
                items.append(cast(dict[str, Any], entry))
        result[key] = items
    return result


async def run_worker_job(
    job_id: str,
    *,
    worker_id: str,
    client: WebClient | None = None,
    stt: SpeechToTextProvider | None = None,
    llm: object | None = None,
) -> WorkerOutcome:
    """Claim and run one lecture job end to end.

    Returns a structured outcome; never raises for expected job failures so
    the Celery layer can decide whether to retry.
    """
    settings = get_settings()
    web: WebClient = client or HttpWebClient()
    try:
        bundle = await web.claim_job(job_id, worker_id)
    except WebCallbackError as exc:
        logger.warning("job=%s claim failed status=%s", job_id, exc.status)
        return WorkerOutcome(status="retry", failure_code="CLAIM_FAILED")
    if bundle is None:
        logger.info("job=%s not claimable (already running, done, cancelled, or dead)", job_id)
        return WorkerOutcome(status="not_claimable")

    job = cast(dict[str, Any], bundle.get("job") or {})
    attempt_count = int(job.get("attemptCount", 1))
    max_attempts = max(1, int(job.get("maxAttempts", 3)))
    audio_url = str(bundle.get("audioUrl", ""))
    glossary = _parse_glossary(bundle.get("glossary"))
    checkpoint_chunks = _load_checkpoint(job.get("checkpoint"))

    provider: SpeechToTextProvider = stt or get_stt_provider()
    temp_dir = tempfile.mkdtemp(prefix=f"classor-job-{job_id}-")
    downloaded_path = os.path.join(temp_dir, "source.audio")
    normalized_path: str | None = None
    chunks: list[tuple[str, int, int]] = []
    chunks_total = 0
    chunks_transcribed = 0

    try:
        logger.info("job=%s attempt=%d/%d stage=preparing", job_id, attempt_count, max_attempts)
        await web.download_audio(audio_url, downloaded_path)
        normalized_path = normalize_audio(downloaded_path, os.path.join(temp_dir, "normalized.wav"))
        duration_ms = get_audio_duration_ms(normalized_path)
        if duration_ms > settings.max_audio_duration_seconds * 1000:
            raise PermanentJobError("AUDIO_TOO_LONG")

        chunks = chunk_audio(
            normalized_path,
            chunk_duration_ms=settings.chunk_seconds * 1000,
            overlap_ms=settings.chunk_overlap_seconds * 1000,
        )
        chunks_total = len(chunks)
        if chunks_total == 0:
            raise PermanentJobError("TRANSCRIPTION_FAILED")

        await web.patch_job(
            job_id,
            {
                "status": "transcribing",
                "stage": "transcribing",
                "progressPercent": 10,
                "checkpoint": {"version": CHECKPOINT_VERSION, "chunks": checkpoint_chunks},
            },
        )

        glossary_terms = [canonical for canonical, _ in glossary]
        for index, (chunk_path, start_ms, end_ms) in enumerate(chunks):
            key = f"{start_ms}-{end_ms}"
            if key in checkpoint_chunks:
                continue
            try:
                result = await provider.transcribe(
                    chunk_path,
                    language=settings.stt_language,
                    glossary=glossary_terms,
                    word_timestamps=False,
                )
            except Exception as exc:
                raise RuntimeError(f"stt chunk {index} failed") from exc
            clamped = _clamp_chunk_segments(result.segments, end_ms - start_ms)
            checkpoint_chunks[key] = [_segment_to_dict(seg) for seg in clamped]
            chunks_transcribed += 1
            done = len(checkpoint_chunks)
            progress = 10 + int(65 * min(done, chunks_total) / chunks_total)
            await web.patch_job(
                job_id,
                {
                    "status": "transcribing",
                    "stage": "transcribing",
                    "progressPercent": min(75, progress),
                    "checkpoint": {
                        "version": CHECKPOINT_VERSION,
                        "chunks": checkpoint_chunks,
                    },
                },
            )

        chunk_results: list[tuple[list[Segment], int, int]] = []
        for _chunk_path, start_ms, end_ms in chunks:
            key = f"{start_ms}-{end_ms}"
            stored = checkpoint_chunks.get(key, [])
            chunk_results.append(([_segment_from_dict(item) for item in stored], start_ms, end_ms))
        raw_segments = merge_segments(
            chunk_results,
            overlap_ms=settings.chunk_overlap_seconds * 1000,
        )

        await web.put_transcript(
            job_id,
            "raw",
            settings.stt_language,
            [_segment_to_dict(seg) for seg in raw_segments if seg.text.strip()],
        )

        await web.patch_job(
            job_id,
            {
                "status": "correcting",
                "stage": "correcting",
                "progressPercent": 80,
            },
        )

        try:
            correction: CorrectionResult = await llm_correct(
                raw_segments,
                glossary,
                llm=cast(Any, llm),
            )
        except Exception as exc:
            raise PermanentJobError("CORRECTION_FAILED") from exc

        corrected_dicts = [_segment_to_dict(seg) for seg in correction.segments if seg.text.strip()]
        if not corrected_dicts:
            corrected_dicts = [_segment_to_dict(seg) for seg in raw_segments if seg.text.strip()]
        await web.put_transcript(
            job_id,
            "corrected",
            settings.stt_language,
            corrected_dicts,
        )

        await web.patch_job(
            job_id,
            {"status": "correcting", "stage": "correcting", "progressPercent": 95},
        )
        await web.complete_job(job_id)
        logger.info(
            "job=%s stage=ready chunks=%d segments=%d method=%s",
            job_id,
            chunks_total,
            len(corrected_dicts),
            correction.method,
        )
        return WorkerOutcome(
            status="completed",
            attempt_count=attempt_count,
            max_attempts=max_attempts,
            method=correction.method,
            chunks_total=chunks_total,
            chunks_transcribed=chunks_transcribed,
            segments=len(corrected_dicts),
        )

    except WebCallbackError as exc:
        if exc.status == 409 and exc.code == "CANCELLED":
            logger.info("job=%s cancelled by user", job_id)
            return WorkerOutcome(
                status="cancelled",
                attempt_count=attempt_count,
                max_attempts=max_attempts,
                chunks_total=chunks_total,
                chunks_transcribed=chunks_transcribed,
            )
        logger.warning("job=%s callback failed status=%s", job_id, exc.status)
        return await _handle_failure(
            web,
            job_id,
            attempt_count=attempt_count,
            max_attempts=max_attempts,
            code="TRANSCRIPTION_FAILED",
            dead_lettered=False,
            chunks_total=chunks_total,
            chunks_transcribed=chunks_transcribed,
        )
    except PermanentJobError as exc:
        return await _handle_failure(
            web,
            job_id,
            attempt_count=attempt_count,
            max_attempts=max_attempts,
            code=exc.code,
            dead_lettered=True,
            chunks_total=chunks_total,
            chunks_transcribed=chunks_transcribed,
        )
    except Exception as exc:
        logger.warning("job=%s attempt=%d failed: %s", job_id, attempt_count, type(exc).__name__)
        dead = attempt_count >= max_attempts
        return await _handle_failure(
            web,
            job_id,
            attempt_count=attempt_count,
            max_attempts=max_attempts,
            code="TRANSCRIPTION_FAILED",
            dead_lettered=dead,
            chunks_total=chunks_total,
            chunks_transcribed=chunks_transcribed,
        )
    finally:
        cleanup_chunk_files(chunks, keep=normalized_path)
        for path in (downloaded_path, normalized_path):
            if path and os.path.exists(path):
                try:
                    os.unlink(path)
                except OSError:
                    pass
        try:
            os.rmdir(temp_dir)
        except OSError:
            pass


async def _handle_failure(
    web: WebClient,
    job_id: str,
    *,
    attempt_count: int,
    max_attempts: int,
    code: str,
    dead_lettered: bool,
    chunks_total: int,
    chunks_transcribed: int,
) -> WorkerOutcome:
    reason = FAILURE_REASONS.get(code, FAILURE_REASONS["TRANSCRIPTION_FAILED"])
    try:
        await web.fail_job(
            job_id,
            {
                "code": code,
                "reason": reason,
                "detail": f"attempt {attempt_count}/{max_attempts} code={code}",
                "deadLettered": dead_lettered,
            },
        )
    except WebCallbackError as exc:
        logger.warning("job=%s fail callback rejected status=%s", job_id, exc.status)
        return WorkerOutcome(
            status="retry",
            attempt_count=attempt_count,
            max_attempts=max_attempts,
            failure_code=code,
        )
    return WorkerOutcome(
        status="dead_lettered" if dead_lettered else "retry",
        attempt_count=attempt_count,
        max_attempts=max_attempts,
        chunks_total=chunks_total,
        chunks_transcribed=chunks_transcribed,
        failure_code=code,
    )


def run_worker_job_sync(job_id: str, worker_id: str) -> WorkerOutcome:
    """Entry point for Celery (sync)."""
    import asyncio

    return asyncio.run(run_worker_job(job_id, worker_id=worker_id))
