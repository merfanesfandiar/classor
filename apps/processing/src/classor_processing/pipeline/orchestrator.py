"""Pipeline orchestrator: runs all stages for a lecture job."""

from __future__ import annotations

import logging
import os

from classor_processing.config import get_settings
from classor_processing.pipeline.audio import (
    chunk_audio,
    get_audio_duration_ms,
    merge_segments,
    normalize_audio,
)
from classor_processing.pipeline.corrector import (
    CorrectionResult,
    deterministic_correct,
    llm_correct,
)
from classor_processing.providers.stt import Segment, get_stt_provider

logger = logging.getLogger("classor.processing.pipeline")

# Glossary: list of (canonical, [mis-transcriptions])
GlossaryType = list[tuple[str, list[str]]]


async def run_pipeline(
    job_id: str,
    audio_path: str,
    glossary: GlossaryType | None = None,
    session_factory: object = None,
) -> None:
    """Run the full pipeline for a job. Updates job state in the database."""
    glossary = glossary or []
    settings = get_settings()

    # This is a simplified orchestrator. In production, each stage would
    # checkpoint to the database and be resumable.

    # Stage 1: Validate and normalize audio
    logger.info("job=%s stage=preparing", job_id)
    normalized = normalize_audio(audio_path)
    duration_ms = get_audio_duration_ms(normalized)
    if duration_ms > settings.max_audio_duration_seconds * 1000:
        raise ValueError(
            f"Audio too long: {duration_ms}ms > {settings.max_audio_duration_seconds * 1000}ms"
        )

    # Stage 2: Chunk
    chunks = chunk_audio(normalized)
    logger.info("job=%s chunks=%d", job_id, len(chunks))

    # Stage 3: Transcribe
    logger.info("job=%s stage=transcribing", job_id)
    stt = get_stt_provider()
    chunk_results: list[tuple[list[Segment], int, int]] = []
    for chunk_path, start_ms, end_ms in chunks:
        result = await stt.transcribe(chunk_path, language="fa", glossary=[g[0] for g in glossary])
        chunk_results.append((result.segments, start_ms, end_ms))

    # Stage 4: Merge
    raw_segments = merge_segments(chunk_results)
    logger.info("job=%s raw_segments=%d", job_id, len(raw_segments))

    # Stage 5: Store raw transcript (in-memory for now; DB write in production)

    # Stage 6: Correct
    logger.info("job=%s stage=correcting", job_id)
    try:
        correction = await llm_correct(raw_segments, glossary)
    except Exception as e:
        logger.warning("job=%s llm correction failed, using deterministic: %s", job_id, e)
        correction = CorrectionResult(
            segments=deterministic_correct(raw_segments, glossary),
            raw_segments=raw_segments,
            method="deterministic",
            llm_rejected=True,
            rejection_reason=str(e),
        )

    corrected_segments = correction.segments
    logger.info(
        "job=%s corrected_segments=%d method=%s", job_id, len(corrected_segments), correction.method
    )

    # Stage 7: Store corrected transcript (in-memory for now)

    # Cleanup temp files
    try:
        os.unlink(normalized)
        for chunk_path, _, _ in chunks:
            if chunk_path != audio_path and os.path.exists(chunk_path):
                os.unlink(chunk_path)
    except OSError:
        pass

    logger.info("job=%s stage=ready", job_id)
