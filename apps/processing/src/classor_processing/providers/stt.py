"""Speech-to-text provider interface and implementations.

All providers return ordered, timestamped segments (milliseconds), an optional
per-segment confidence in [0, 1], and the detected language. Selection is
configuration only; the pipeline never branches on a provider name.
"""

from __future__ import annotations

import asyncio
import importlib
import json
import math
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from classor_processing.config import get_settings

DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[3] / "fixtures" / "stt"

# Synthetic lecture lines used when no named fixture matches the audio. They
# deliberately include technical terms and typical recognition mistakes so the
# fixture pipeline exercises correction as well as chunk merging.
SYNTHETIC_LINES: tuple[str, ...] = (
    "سلام. امروز دربارهٔ الگوریتم‌های مرتب‌سازی صحبت می‌کنیم.",
    "مرتب‌سازی سریع یا Quick Sort در حالت میانگین پیچیدگی O of n log n دارد.",
    "در بدترین حالت پیچیدگی زمانی آن O of n squared می‌شود.",
    "پشته یک ساختمان دادهٔ LIFO است و عملیات push و pop دارد.",
    "درخت دودویی جستجو برای ذخیرهٔ کلیدها استفاده می‌شود.",
    "جستجوی دودویی فقط روی آرایهٔ مرتب کار می‌کند.",
)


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
    # Low-confidence or explicitly flagged segments are highlighted in the UI.
    uncertain: bool = False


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


def _confidence_from_logprob(value: object) -> float | None:
    if not isinstance(value, int | float):
        return None
    if not math.isfinite(float(value)):
        return None
    # avg_logprob is <= 0; exp maps it to a 0..1 confidence.
    return max(0.0, min(1.0, math.exp(float(value))))


# ---- Fixture provider ----


class FixtureProvider:
    """Deterministic canned transcripts for CI and development.

    Reads JSON files from a fixtures directory. Simulates latency and specific
    failures (timeout, empty, corrupt) based on filename patterns. Refused in
    production by config validation.
    """

    def __init__(self, fixtures_dir: str | None = None, simulate_latency_ms: int = 0) -> None:
        settings_dir = get_settings().stt_fixtures_dir
        configured = fixtures_dir or settings_dir or os.environ.get("STT_FIXTURES_DIR", "")
        self.fixtures_dir = Path(configured) if configured else DEFAULT_FIXTURES_DIR
        self.simulate_latency_ms = simulate_latency_ms
        self.provider_name = "fixture"

    def _duration_ms(self, audio_path: str) -> int:
        from classor_processing.pipeline.audio import get_audio_duration_ms

        try:
            duration = get_audio_duration_ms(audio_path)
        except Exception:
            duration = 5_000
        return max(1_000, duration)

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        del glossary, word_timestamps
        if self.simulate_latency_ms > 0:
            await asyncio.sleep(self.simulate_latency_ms / 1000.0)

        basename = Path(audio_path).name.lower()
        if "timeout" in basename:
            await asyncio.sleep(100)
            raise TimeoutError("Simulated STT timeout")
        if "empty" in basename:
            return TranscriptionResult(segments=[], language=language, provider=self.provider_name)
        if "corrupt" in basename:
            raise ValueError("Simulated corrupt audio")

        fixture_path = self.fixtures_dir / (Path(audio_path).stem + ".json")
        if not fixture_path.exists():
            duration_ms = self._duration_ms(audio_path)
            step_ms = 5_000
            count = max(1, math.ceil(duration_ms / step_ms))
            synthetic: list[Segment] = []
            for index in range(count):
                start = index * step_ms
                end = min(duration_ms, start + step_ms)
                if end <= start:
                    break
                synthetic.append(
                    Segment(
                        start_ms=start,
                        end_ms=end,
                        text=SYNTHETIC_LINES[index % len(SYNTHETIC_LINES)],
                        confidence=0.9,
                        language=language,
                    )
                )
            return TranscriptionResult(
                segments=synthetic,
                language=language,
                provider=self.provider_name,
            )

        data = json.loads(fixture_path.read_text(encoding="utf-8"))
        segments = [
            Segment(
                start_ms=int(s["start_ms"]),
                end_ms=int(s["end_ms"]),
                text=str(s["text"]),
                confidence=(float(s["confidence"]) if s.get("confidence") is not None else None),
                language=str(s.get("language", language)),
            )
            for s in data.get("segments", [])
        ]
        return TranscriptionResult(
            segments=segments,
            language=str(data.get("language", language)),
            provider=self.provider_name,
        )


# ---- MLX provider (Apple Silicon) ----


class MlxProvider:
    """Runs Whisper via mlx-whisper on Apple Silicon.

    Model path is a Hugging Face repo ID (downloaded by
    apps/processing/scripts/fetch-stt-model) or a local directory. Requires
    mlx-whisper installed.
    """

    def __init__(self, model_path: str = "mlx-community/whisper-large-v3-turbo") -> None:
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
        mlx_whisper: Any = importlib.import_module("mlx_whisper")
        initial_prompt = ", ".join(glossary) if glossary else None

        def run() -> dict[str, Any]:
            result: dict[str, Any] = mlx_whisper.transcribe(
                audio_path,
                path_or_hf_repo=self.model_path,
                language=language,
                initial_prompt=initial_prompt,
                word_timestamps=word_timestamps,
                verbose=False,
            )
            return result

        result = await asyncio.to_thread(run)

        segments = []
        for seg in result.get("segments", []):
            text = str(seg.get("text", "")).strip()
            if not text:
                continue
            segments.append(
                Segment(
                    start_ms=int(float(seg["start"]) * 1000),
                    end_ms=int(float(seg["end"]) * 1000),
                    text=text,
                    confidence=_confidence_from_logprob(seg.get("avg_logprob")),
                    language=language,
                )
            )
        return TranscriptionResult(
            segments=segments,
            language=str(result.get("language", language)),
            provider=self.provider_name,
            model_version=self.model_path,
        )


# ---- CUDA provider (NVIDIA, untested) ----


class CudaProvider:
    """faster-whisper on NVIDIA GPUs. NOT TESTED — no GPU available in dev.

    Implemented behind the same interface for future server deployment. The
    optional dependency faster-whisper is not installed in this repository.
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
            faster_whisper: Any = importlib.import_module("faster_whisper")
        except ImportError as exc:
            raise RuntimeError(
                "faster-whisper is not installed; cuda provider unavailable"
            ) from exc

        if self._model is None:
            self._model = faster_whisper.WhisperModel(
                self.model_path, device="cuda", compute_type="float16"
            )

        initial_prompt = ", ".join(glossary) if glossary else None

        def run() -> tuple[list[dict[str, object]], str]:
            segments_gen, info = self._model.transcribe(
                audio_path,
                language=language,
                initial_prompt=initial_prompt,
                word_timestamps=word_timestamps,
                vad_filter=True,
            )
            collected: list[dict[str, object]] = []
            for seg in segments_gen:
                collected.append(
                    {
                        "start": seg.start,
                        "end": seg.end,
                        "text": seg.text,
                        "avg_logprob": getattr(seg, "avg_logprob", None),
                    }
                )
            return collected, str(getattr(info, "language", language))

        raw_segments, detected_language = await asyncio.to_thread(run)
        segments = []
        for seg in raw_segments:
            text = str(seg["text"]).strip()
            if not text:
                continue
            segments.append(
                Segment(
                    start_ms=int(float(str(seg["start"])) * 1000),
                    end_ms=int(float(str(seg["end"])) * 1000),
                    text=text,
                    confidence=_confidence_from_logprob(seg.get("avg_logprob")),
                    language=detected_language,
                )
            )
        return TranscriptionResult(
            segments=segments,
            language=detected_language,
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
            model_path=settings.stt_model_path or "mlx-community/whisper-large-v3-turbo"
        )
    if kind == "cuda":
        return CudaProvider(model_path=settings.stt_model_path or "large-v3")
    raise ValueError(f"Unknown STT provider: {kind}")
