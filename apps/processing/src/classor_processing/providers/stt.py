"""Speech-to-text provider interface and implementations."""

from __future__ import annotations

import asyncio
import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from classor_processing.config import get_settings


@dataclass
class Segment:
    start_ms: int
    end_ms: int
    text: str
    confidence: float | None = None
    language: str = "fa"
    # Original position in the stored transcript. Section regeneration uses
    # this so source references still point at real transcript segments.
    original_index: int | None = None


@dataclass
class TranscriptionResult:
    segments: list[Segment]
    language: str = "fa"
    provider: str = ""
    model_version: str = ""


class SpeechToTextProvider(Protocol):
    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult: ...


# ---- Fixture provider ----


class FixtureProvider:
    """Deterministic canned transcripts for CI and development.

    Reads JSON files from a fixtures directory. Simulates latency and specific
    failures (timeout, empty, corrupt) based on filename patterns.
    """

    def __init__(self, fixtures_dir: str | None = None, simulate_latency_ms: int = 0) -> None:
        self.fixtures_dir = Path(
            fixtures_dir or os.environ.get("STT_FIXTURES_DIR", "/tmp/stt-fixtures")  # noqa: S108
        )
        self.simulate_latency_ms = simulate_latency_ms
        self.provider_name = "fixture"

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        if self.simulate_latency_ms > 0:
            await asyncio.sleep(self.simulate_latency_ms / 1000.0)

        # Simulate failures based on filename
        basename = Path(audio_path).name.lower()
        if "timeout" in basename:
            await asyncio.sleep(100)
            raise TimeoutError("Simulated STT timeout")
        if "empty" in basename:
            return TranscriptionResult(segments=[], language=language, provider=self.provider_name)
        if "corrupt" in basename:
            raise ValueError("Simulated corrupt audio")

        # Load fixture
        fixture_path = self.fixtures_dir / (Path(audio_path).stem + ".json")
        if not fixture_path.exists():
            # Generate a minimal deterministic transcript
            return TranscriptionResult(
                segments=[
                    Segment(
                        start_ms=0,
                        end_ms=5000,
                        text="متن آزمایشی ضبط شده.",
                        confidence=0.9,
                        language=language,
                    )
                ],
                language=language,
                provider=self.provider_name,
            )

        data = json.loads(fixture_path.read_text())
        segments = [
            Segment(
                start_ms=s["start_ms"],
                end_ms=s["end_ms"],
                text=s["text"],
                confidence=s.get("confidence", 0.9),
                language=s.get("language", language),
            )
            for s in data.get("segments", [])
        ]
        return TranscriptionResult(
            segments=segments, language=data.get("language", language), provider=self.provider_name
        )


# ---- MLX provider (Apple Silicon) ----


class MlxProvider:
    """Runs Whisper via mlx-whisper on Apple Silicon.

    Requires mlx-whisper installed. Model path is a Hugging Face repo ID
    or local path. Untested on models other than the standard Whisper large-v3.
    """

    def __init__(self, model_path: str = "mlx-community/whisper-large-v3-mlx") -> None:
        self.model_path = model_path
        self.provider_name = "mlx"

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        import mlx_whisper  # type: ignore[import-untyped]

        initial_prompt = None
        if glossary:
            initial_prompt = ", ".join(glossary)

        result = await asyncio.to_thread(
            mlx_whisper.transcribe,
            audio_path,
            path_or_hf_repo=self.model_path,
            language=language,
            initial_prompt=initial_prompt,
            word_timestamps=word_timestamps,
            verbose=False,
        )

        segments = []
        for seg in result.get("segments", []):
            segments.append(
                Segment(
                    start_ms=int(seg["start"] * 1000),
                    end_ms=int(seg["end"] * 1000),
                    text=seg["text"].strip(),
                    confidence=None,
                    language=language,
                )
            )
        return TranscriptionResult(
            segments=segments,
            language=result.get("language", language),
            provider=self.provider_name,
            model_version=self.model_path,
        )


# ---- CUDA provider (NVIDIA, untested) ----


class CudaProvider:
    """faster-whisper on NVIDIA GPUs. NOT TESTED — no GPU available in dev.

    Implementing behind the same interface for future server deployment.
    """

    def __init__(self, model_path: str = "large-v3") -> None:
        self.model_path = model_path
        self.provider_name = "cuda"
        self._model: Any = None

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        try:
            from faster_whisper import WhisperModel  # type: ignore[import-not-found]
        except ImportError as e:
            raise RuntimeError("faster-whisper is not installed; cuda provider unavailable") from e

        if self._model is None:
            self._model = WhisperModel(self.model_path, device="cuda", compute_type="float16")

        initial_prompt = ", ".join(glossary) if glossary else None
        segments_gen, info = await asyncio.to_thread(
            self._model.transcribe,
            audio_path,
            language=language,
            initial_prompt=initial_prompt,
            word_timestamps=word_timestamps,
            vad_filter=True,
        )

        segments = []
        for seg in segments_gen:
            segments.append(
                Segment(
                    start_ms=int(seg.start * 1000),
                    end_ms=int(seg.end * 1000),
                    text=seg.text.strip(),
                    confidence=getattr(seg, "avg_logprob", None),
                    language=language,
                )
            )
        return TranscriptionResult(
            segments=segments,
            language=info.language,
            provider=self.provider_name,
            model_version=self.model_path,
        )


def get_stt_provider() -> SpeechToTextProvider:
    settings = get_settings()
    kind = settings.stt_provider
    if kind == "fixture":
        return FixtureProvider()
    if kind == "mlx":
        return MlxProvider(
            model_path=settings.stt_model_path or "mlx-community/whisper-large-v3-mlx"
        )
    if kind == "cuda":
        return CudaProvider(model_path=settings.stt_model_path or "large-v3")
    raise ValueError(f"Unknown STT provider: {kind}")
