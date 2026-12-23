"""Worker pipeline tests: checkpoints, resume, cancel, retries, dead-letter."""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import tempfile
from typing import Any

import pytest

from classor_processing.pipeline.corrector import deterministic_correct
from classor_processing.providers.llm import LlmResult
from classor_processing.providers.stt import Segment, TranscriptionResult
from classor_processing.worker.pipeline_worker import run_worker_job
from classor_processing.worker.web_client import RecordingWebClient

JOB_ID = "job-1"


def _make_audio(path: str, seconds: float = 12.0) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=330:duration={seconds}",
            "-ar",
            "16000",
            "-ac",
            "1",
            path,
        ],
        capture_output=True,
        check=True,
    )


class FakeStt:
    """Deterministic STT provider with optional failure on a given call."""

    def __init__(self, fail_on_call: int | None = None, start_counter: int = 0) -> None:
        self.calls = 0
        self.counter = start_counter
        self.fail_on_call = fail_on_call

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        del audio_path, glossary, word_timestamps
        self.calls += 1
        self.counter += 1
        if self.fail_on_call is not None and self.calls == self.fail_on_call:
            raise RuntimeError("simulated crash mid-transcription")
        return TranscriptionResult(
            segments=[
                Segment(
                    start_ms=0,
                    end_ms=2_500,
                    text=f"بخش شمارهٔ {self.counter} دربارهٔ درخت دودویی جستجو است.",
                    confidence=0.9,
                    language=language,
                ),
                Segment(
                    start_ms=2_500,
                    end_ms=4_900,
                    text=f"ادامهٔ بخش {self.counter} دربارهٔ پیچیدگی زمانی است.",
                    confidence=0.9,
                    language=language,
                ),
            ],
            language=language,
            provider="fake",
        )


class EchoLlm:
    """Fake corrector LLM that returns each input line unchanged."""

    def __init__(self, replace_with: str | None = None) -> None:
        self.calls = 0
        self.replace_with = replace_with

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None = None,
        temperature: float = 0.0,
    ) -> LlmResult:
        del system_prompt, schema, temperature
        lines = [
            match.group(1) for match in re.finditer(r"^\d+\.\s?(.*)$", user_prompt, re.MULTILINE)
        ]
        if self.replace_with is not None:
            lines = [self.replace_with for _ in lines]
        self.calls += 1
        return LlmResult(
            content=json.dumps({"lines": lines}),
            input_tokens=10,
            output_tokens=10,
            provider="fake",
            model="fake",
        )


def _bundle(audio_path: str, **job_overrides: object) -> dict[str, Any]:
    job: dict[str, Any] = {
        "id": JOB_ID,
        "lectureSessionId": "lecture-1",
        "status": "preparing",
        "attemptCount": 1,
        "maxAttempts": 3,
        "checkpoint": None,
        **job_overrides,
    }
    return {
        "job": job,
        "lecture": {"id": "lecture-1", "title": "ساختمان داده"},
        "audio": {"id": "audio-1", "mimeType": "audio/wav"},
        "audioUrl": "http://internal.test/signed",
        "glossary": [["درخت دودویی جستجو", ["درخت دودویی جستجو"]]],
        "_audio_source": audio_path,
    }


@pytest.fixture
def audio_file(valid_env: None, monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setenv("PROCESSING_CHUNK_SECONDS", "5")
    monkeypatch.setenv("PROCESSING_CHUNK_OVERLAP_SECONDS", "1")
    monkeypatch.setenv("PROCESSING_LLM_PROVIDER", "fixture")
    monkeypatch.setenv("PROCESSING_STT_PROVIDER", "fixture")
    fd, path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    _make_audio(path, seconds=13.0)
    yield path
    if os.path.exists(path):
        os.unlink(path)


def test_full_pipeline_persists_raw_and_corrected_and_completes(
    audio_file: str,
) -> None:
    client = RecordingWebClient(_bundle(audio_file))
    stt = FakeStt()
    outcome = asyncio.run(
        run_worker_job(JOB_ID, worker_id="test-worker", client=client, stt=stt, llm=EchoLlm())
    )
    assert outcome.status == "completed"
    assert outcome.chunks_total >= 3
    assert outcome.chunks_transcribed == outcome.chunks_total == stt.calls
    assert client.completed is True
    assert client.failures == []
    assert client.raw_transcript is not None
    assert client.corrected_transcript is not None
    assert len(client.raw_transcript) >= outcome.chunks_total * 2
    assert client.corrected_transcript
    # Checkpoint was persisted after every chunk.
    assert client.checkpoint is not None
    assert len(client.checkpoint["chunks"]) == outcome.chunks_total
    # Progress is monotonic across patches.
    eligible = [p["progressPercent"] for p in client.patches if "progressPercent" in p]
    assert eligible == sorted(eligible)
    # Raw is stored before correction starts.
    kinds = [(kind, payload) for kind, _, payload in client.calls]
    raw_index = next(i for i, (k, p) in enumerate(kinds) if k == "put" and p["version"] == "raw")
    assert any(k == "patch" and p["status"] == "correcting" for k, p in kinds[:raw_index]) is False
    assert any(k == "patch" and p["status"] == "correcting" for k, p in kinds[raw_index:])


def test_kill_and_restart_resumes_without_retranscribing_done_chunks(
    audio_file: str,
) -> None:
    failing_client = RecordingWebClient(_bundle(audio_file))
    first = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=failing_client,
            stt=FakeStt(fail_on_call=2),
            llm=EchoLlm(),
        )
    )
    assert first.status == "retry"
    assert first.chunks_transcribed == 1
    assert failing_client.checkpoint is not None
    assert len(failing_client.checkpoint["chunks"]) == 1
    assert failing_client.completed is False
    assert failing_client.raw_transcript is None
    assert failing_client.failures[0]["deadLettered"] is False

    resumed_client = RecordingWebClient(
        _bundle(audio_file, attemptCount=2, checkpoint=failing_client.checkpoint)
    )
    # Continue the unique numbering after the first chunk that was checkpointed.
    resumed_stt = FakeStt(start_counter=1)
    second = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-2",
            client=resumed_client,
            stt=resumed_stt,
            llm=EchoLlm(),
        )
    )
    assert second.status == "completed"
    assert second.chunks_total == first.chunks_total
    # Chunk 1 came from the checkpoint; only the remaining chunks were transcribed.
    assert resumed_stt.calls == second.chunks_total - 1
    assert resumed_client.completed is True
    assert resumed_client.checkpoint is not None
    assert len(resumed_client.checkpoint["chunks"]) == second.chunks_total
    raw_texts = [seg["text"] for seg in resumed_client.raw_transcript or []]
    assert len(raw_texts) == len(set(raw_texts)), "duplicate content after resume"


def test_final_attempt_failure_is_dead_lettered(audio_file: str) -> None:
    client = RecordingWebClient(_bundle(audio_file, attemptCount=3, maxAttempts=3))
    outcome = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=client,
            stt=FakeStt(fail_on_call=1),
            llm=EchoLlm(),
        )
    )
    assert outcome.status == "dead_lettered"
    assert client.failures == [
        {
            "code": "TRANSCRIPTION_FAILED",
            "reason": "پردازش این جلسه ناموفق بود. دوباره تلاش کن.",
            "detail": "attempt 3/3 code=TRANSCRIPTION_FAILED",
            "deadLettered": True,
        }
    ]
    assert client.completed is False


def test_cancelled_job_stops_without_failure_callback(audio_file: str) -> None:
    client = RecordingWebClient(_bundle(audio_file))
    client.cancelled = True
    outcome = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=client,
            stt=FakeStt(),
            llm=EchoLlm(),
        )
    )
    assert outcome.status == "cancelled"
    assert client.failures == []
    assert client.completed is False
    assert client.raw_transcript is None


def test_over_editing_llm_output_falls_back_to_deterministic(
    audio_file: str,
) -> None:
    client = RecordingWebClient(_bundle(audio_file))
    stt = FakeStt()
    outcome = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=client,
            stt=stt,
            llm=EchoLlm(replace_with="متن کاملاً متفاوت و ساختگی"),
        )
    )
    assert outcome.status == "completed"
    assert outcome.method == "deterministic"
    assert client.corrected_transcript is not None
    # Corrected text must not contain the fabricated replacement.
    assert all("ساختگی" not in seg["text"] for seg in client.corrected_transcript)
    assert client.raw_transcript is not None


def test_missing_audio_fails_without_crashing(audio_file: str) -> None:
    client = RecordingWebClient(_bundle("/does/not/exist.wav"))
    outcome = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=client,
            stt=FakeStt(),
            llm=EchoLlm(),
        )
    )
    assert outcome.status == "retry"
    assert client.failures and client.failures[0]["code"] == "TRANSCRIPTION_FAILED"


def test_audio_too_long_is_permanent_dead_letter(
    audio_file: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PROCESSING_MAX_AUDIO_DURATION_SECONDS", "2")
    client = RecordingWebClient(_bundle(audio_file))
    outcome = asyncio.run(
        run_worker_job(
            JOB_ID,
            worker_id="worker-1",
            client=client,
            stt=FakeStt(),
            llm=EchoLlm(),
        )
    )
    assert outcome.status == "dead_lettered"
    assert outcome.failure_code == "AUDIO_TOO_LONG"
    assert client.failures[0]["deadLettered"] is True


def test_deterministic_correction_keeps_timeline() -> None:
    raw = [Segment(start_ms=0, end_ms=1_000, text="درخت دو دویی جستجو")]
    corrected = deterministic_correct(raw, [("درخت دودویی جستجو", ["درخت دو دویی جستجو"])])
    assert corrected[0].text == "درخت دودویی جستجو"
    assert corrected[0].start_ms == 0
    assert corrected[0].end_ms == 1_000
