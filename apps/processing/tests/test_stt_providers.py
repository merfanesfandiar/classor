"""Shared STT provider contract tests.

Every provider must return ordered, timestamped segments with optional
confidence in [0, 1] and a detected language. Real-model providers are skipped
with an explicit reason when their hardware/model is unavailable; the fixture
provider always runs the full contract.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import tempfile
from pathlib import Path

import pytest

from classor_processing.providers.stt import (
    CudaProvider,
    FixtureProvider,
    MlxProvider,
    SpeechToTextProvider,
    TranscriptionResult,
)


def _make_speech_like_audio(path: str, seconds: float = 6.0) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=440:duration={seconds}",
            "-ar",
            "16000",
            "-ac",
            "1",
            path,
        ],
        capture_output=True,
        check=True,
    )


def assert_provider_contract(result: TranscriptionResult) -> None:
    assert result.language
    assert len(result.language) >= 2
    previous_start = -1
    for segment in result.segments:
        assert segment.text.strip()
        assert segment.start_ms >= 0
        assert segment.end_ms >= segment.start_ms
        assert segment.start_ms >= previous_start, "segments must be ordered"
        previous_start = segment.start_ms
        if segment.confidence is not None:
            assert 0.0 <= segment.confidence <= 1.0


def test_fixture_provider_satisfies_contract(valid_env: None) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        audio = os.path.join(tmp, "lecture.wav")
        _make_speech_like_audio(audio, seconds=6.0)
        provider: SpeechToTextProvider = FixtureProvider()
        result = asyncio.run(
            provider.transcribe(
                audio,
                language="fa",
                glossary=["درخت دودویی جستجو"],
                word_timestamps=True,
            )
        )
    assert_provider_contract(result)
    assert result.provider == "fixture"
    assert len(result.segments) >= 2
    assert result.segments[-1].end_ms <= 6_000


def test_fixture_provider_loads_named_fixture(valid_env: None) -> None:
    fixtures = Path(__file__).resolve().parents[1] / "fixtures" / "stt"
    data = __import__("json").loads((fixtures / "data-structures.json").read_text())
    result = asyncio.run(FixtureProvider().transcribe(str(fixtures / "data-structures.json")))
    assert_provider_contract(result)
    assert len(result.segments) == len(data["segments"])


def test_mlx_provider_contract_requires_local_model() -> None:
    if os.environ.get("CLASSOR_RUN_MLX_TEST") != "1":
        pytest.skip(
            "MLX contract test skipped: needs Apple Silicon, mlx-whisper weights "
            "cached locally, and CLASSOR_RUN_MLX_TEST=1 (model download is opt-in)"
        )
    with tempfile.TemporaryDirectory() as tmp:
        audio = os.path.join(tmp, "lecture.wav")
        _make_speech_like_audio(audio, seconds=3.0)
        provider = MlxProvider(
            model_path=os.environ.get("PROCESSING_STT_MODEL_PATH", "mlx-community/whisper-tiny-mlx")
        )
        result = asyncio.run(provider.transcribe(audio, language="fa"))
    assert_provider_contract(result)


def test_cuda_provider_is_implemented_but_untested() -> None:
    provider = CudaProvider()
    assert provider.provider_name == "cuda"
    pytest.skip(
        "CUDA provider untested: requires an NVIDIA GPU and faster-whisper, "
        "which this Apple Silicon development machine does not have"
    )


def test_mlx_provider_metadata_before_model_load() -> None:
    provider = MlxProvider(model_path="mlx-community/whisper-tiny-mlx")
    assert provider.provider_name == "mlx"
    assert provider.model_path == "mlx-community/whisper-tiny-mlx"
