"""STT evaluation harness.

Runs audio files through the configured speech-to-text provider and reports
text quality metrics (WER, CER, technical-term accuracy), real-time factor and
a side-by-side diff against optional reference transcripts.

Default provider is ``fixture`` (deterministic, zero network, zero spend).
Real providers (``mlx``, ``cuda``) require local model weights and are opt-in
via ``--provider``.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import time
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

from classor_processing.pipeline.audio import get_audio_duration_ms
from classor_processing.pipeline.corrector import normalize_persian
from classor_processing.providers.stt import SpeechToTextProvider, get_stt_provider

AUDIO_EXTENSIONS = (".wav", ".mp3", ".m4a", ".flac", ".ogg")

_PUNCTUATION_RE = re.compile(r"[.,!:;?()\[\]{}«»\"'،؛؟…\-–—]")


def normalize_for_scoring(text: str) -> str:
    """Normalize Persian variants and punctuation so scoring is fair."""
    normalized = normalize_persian(text).casefold()
    normalized = _PUNCTUATION_RE.sub(" ", normalized)
    return " ".join(normalized.split())


def edit_distance(reference: list[str] | str, hypothesis: list[str] | str) -> int:
    """Levenshtein edit distance over tokens or characters."""
    ref_len = len(reference)
    hyp_len = len(hypothesis)
    if ref_len == 0:
        return hyp_len
    if hyp_len == 0:
        return ref_len
    previous = list(range(hyp_len + 1))
    for i in range(1, ref_len + 1):
        current = [i] + [0] * hyp_len
        ref_item = reference[i - 1]
        for j in range(1, hyp_len + 1):
            cost = 0 if ref_item == hypothesis[j - 1] else 1
            current[j] = min(
                previous[j] + 1,
                current[j - 1] + 1,
                previous[j - 1] + cost,
            )
        previous = current
    return previous[hyp_len]


def compute_wer(reference: str, hypothesis: str) -> float:
    """Word error rate; 0.0 is perfect. Empty reference is 0/1."""
    ref_words = normalize_for_scoring(reference).split()
    hyp_words = normalize_for_scoring(hypothesis).split()
    if not ref_words:
        return 0.0 if not hyp_words else 1.0
    return edit_distance(ref_words, hyp_words) / len(ref_words)


def compute_cer(reference: str, hypothesis: str) -> float:
    """Character error rate; 0.0 is perfect."""
    ref_chars = normalize_for_scoring(reference).replace(" ", "")
    hyp_chars = normalize_for_scoring(hypothesis).replace(" ", "")
    if not ref_chars:
        return 0.0 if not hyp_chars else 1.0
    return edit_distance(list(ref_chars), list(hyp_chars)) / len(ref_chars)


def term_accuracy(
    reference: str, hypothesis: str, glossary_terms: list[str]
) -> tuple[float, list[str], list[str]]:
    """Technical-term accuracy over glossary terms expected in the reference.

    Returns (accuracy, matched_terms, missed_terms). Terms absent from the
    reference are not expected in the hypothesis and are ignored. If no term
    is expected, accuracy is 1.0.
    """
    ref_norm = normalize_for_scoring(reference)
    hyp_norm = normalize_for_scoring(hypothesis)
    expected = [term for term in glossary_terms if normalize_for_scoring(term) in ref_norm]
    if not expected:
        return 1.0, [], []
    matched = [term for term in expected if normalize_for_scoring(term) in hyp_norm]
    missed = [term for term in expected if term not in matched]
    return len(matched) / len(expected), matched, missed


def side_by_side_diff(reference: str, hypothesis: str) -> str:
    """Word-level inline diff: unchanged, [-removed-], and {+added+} words."""
    ref_words = normalize_for_scoring(reference).split()
    hyp_words = normalize_for_scoring(hypothesis).split()
    matcher = SequenceMatcher(None, ref_words, hyp_words, autojunk=False)
    parts: list[str] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            parts.extend(ref_words[i1:i2])
        elif tag == "delete":
            parts.append("[-" + " ".join(ref_words[i1:i2]) + "-]")
        elif tag == "insert":
            parts.append("{+" + " ".join(hyp_words[j1:j2]) + "+}")
        else:
            parts.append("[-" + " ".join(ref_words[i1:i2]) + "-]")
            parts.append("{+" + " ".join(hyp_words[j1:j2]) + "+}")
    return " ".join(parts)


@dataclass
class AudioResult:
    audio: Path
    duration_s: float
    processing_s: float
    rtf: float
    provider: str
    model_version: str
    language: str
    hypothesis: str
    segment_count: int
    reference: str | None
    wer: float | None
    cer: float | None
    term_accuracy: float | None
    matched_terms: list[str]
    missed_terms: list[str]
    diff: str | None


def _resolve_reference(
    audio: Path,
    reference_files: dict[str, Path],
) -> str | None:
    path = reference_files.get(audio.stem)
    if path is None:
        return None
    return path.read_text(encoding="utf-8").strip()


def collect_audio_files(audio_paths: list[Path], audio_dir: Path | None) -> list[Path]:
    files: list[Path] = []
    for path in audio_paths:
        if not path.exists():
            raise FileNotFoundError(f"audio file not found: {path}")
        files.append(path)
    if audio_dir is not None:
        if not audio_dir.is_dir():
            raise FileNotFoundError(f"audio directory not found: {audio_dir}")
        for ext in AUDIO_EXTENSIONS:
            files.extend(sorted(audio_dir.glob(f"*{ext}")))
    unique = sorted({path.resolve() for path in files})
    if not unique:
        raise FileNotFoundError("no audio files found")
    return unique


def load_glossary_terms(path: Path | None) -> list[str]:
    if path is None:
        return []
    data: Any = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        terms: list[str] = []
        for item in data:
            if isinstance(item, str):
                terms.append(item)
            elif isinstance(item, list) and item and isinstance(item[0], str):
                terms.append(item[0])
        return terms
    if isinstance(data, dict):
        entries = data.get("terms", [])
        terms = []
        for entry in entries:
            if isinstance(entry, str):
                terms.append(entry)
            elif isinstance(entry, dict) and isinstance(entry.get("canonical"), str):
                terms.append(entry["canonical"])
        return terms
    raise ValueError("glossary must be a JSON list or an object with 'terms'")


async def evaluate_file(
    audio: Path,
    *,
    provider: SpeechToTextProvider,
    language: str,
    glossary_terms: list[str],
    reference: str | None,
) -> AudioResult:
    duration_ms = max(1, get_audio_duration_ms(str(audio)))
    duration_s = duration_ms / 1000.0
    started = time.perf_counter()
    transcription = await provider.transcribe(
        str(audio),
        language=language,
        glossary=glossary_terms or None,
    )
    processing_s = time.perf_counter() - started
    hypothesis = " ".join(segment.text.strip() for segment in transcription.segments).strip()
    rtf = processing_s / duration_s

    wer: float | None = None
    cer: float | None = None
    accuracy: float | None = None
    matched: list[str] = []
    missed: list[str] = []
    diff: str | None = None
    if reference is not None:
        wer = compute_wer(reference, hypothesis)
        cer = compute_cer(reference, hypothesis)
        accuracy, matched, missed = term_accuracy(reference, hypothesis, glossary_terms)
        diff = side_by_side_diff(reference, hypothesis)

    return AudioResult(
        audio=audio,
        duration_s=duration_s,
        processing_s=processing_s,
        rtf=rtf,
        provider=transcription.provider or "unknown",
        model_version=transcription.model_version,
        language=transcription.language,
        hypothesis=hypothesis,
        segment_count=len(transcription.segments),
        reference=reference,
        wer=wer,
        cer=cer,
        term_accuracy=accuracy,
        matched_terms=matched,
        missed_terms=missed,
        diff=diff,
    )


def render_report(results: list[AudioResult], provider_name: str) -> str:
    lines = [
        "# STT Evaluation Report",
        "",
        f"- Provider: `{provider_name}`",
        f"- Files: {len(results)}",
        "",
    ]
    scored = [result for result in results if result.reference is not None]
    if scored:
        avg_wer = sum(result.wer or 0.0 for result in scored) / len(scored)
        avg_cer = sum(result.cer or 0.0 for result in scored) / len(scored)
        avg_term = sum(result.term_accuracy or 0.0 for result in scored) / len(scored)
        lines.extend(
            [
                "## Summary",
                "",
                f"- Mean WER: {avg_wer:.3f}",
                f"- Mean CER: {avg_cer:.3f}",
                f"- Mean technical-term accuracy: {avg_term:.3f}",
                f"- Mean RTF: {sum(result.rtf for result in results) / len(results):.3f}",
                "",
            ]
        )
    else:
        mean_rtf = sum(result.rtf for result in results) / len(results)
        lines.extend(["## Summary", "", f"- Mean RTF: {mean_rtf:.3f}", ""])

    for result in results:
        model_suffix = f" ({result.model_version})" if result.model_version else ""
        lines.extend(
            [
                f"## {result.audio.name}",
                "",
                f"- Provider: `{result.provider}`{model_suffix}",
                f"- Language: `{result.language}`",
                f"- Segments: {result.segment_count}",
                f"- Duration: {result.duration_s:.2f}s",
                f"- Processing time: {result.processing_s:.3f}s",
                f"- RTF: {result.rtf:.4f}",
            ]
        )
        if result.reference is not None:
            lines.extend(
                [
                    f"- WER: {(result.wer or 0.0):.3f}",
                    f"- CER: {(result.cer or 0.0):.3f}",
                    f"- Technical-term accuracy: {(result.term_accuracy or 0.0):.3f}",
                ]
            )
            if result.missed_terms:
                lines.append(f"- Missed terms: {', '.join(result.missed_terms)}")
            lines.extend(
                [
                    "",
                    "### Reference",
                    "",
                    result.reference,
                    "",
                    "### Hypothesis",
                    "",
                    result.hypothesis,
                    "",
                    "### Side-by-side diff",
                    "",
                    "```",
                    result.diff or "",
                    "```",
                ]
            )
        elif result.hypothesis:
            lines.extend(["", "### Hypothesis", "", result.hypothesis])
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="stt-eval",
        description="Evaluate STT providers: WER, CER, technical-term accuracy, RTF, diff.",
    )
    parser.add_argument(
        "--audio",
        action="append",
        type=Path,
        default=[],
        help="Audio file to evaluate (repeatable).",
    )
    parser.add_argument("--audio-dir", type=Path, help="Directory of audio files.")
    parser.add_argument(
        "--reference",
        action="append",
        type=Path,
        default=[],
        help="Reference transcript for the matching audio stem (repeatable).",
    )
    parser.add_argument(
        "--reference-dir",
        type=Path,
        help="Directory with <audio-stem>.txt reference transcripts.",
    )
    parser.add_argument(
        "--provider",
        help="STT provider override (fixture, mlx, cuda). Defaults to config.",
    )
    parser.add_argument("--model", help="Model path override for mlx/cuda provider.")
    parser.add_argument("--language", default="fa", help="Spoken language code.")
    parser.add_argument(
        "--glossary",
        type=Path,
        help="JSON file with glossary terms (list or {terms:[{canonical}]}).",
    )
    parser.add_argument(
        "--report",
        type=Path,
        default=Path("stt-eval-report.md"),
        help="Output markdown report file.",
    )
    parser.add_argument(
        "--json",
        type=Path,
        help="Optional machine-readable JSON summary path.",
    )
    return parser


def _build_provider(args: argparse.Namespace) -> SpeechToTextProvider:
    if args.provider or args.model:
        import os

        if args.provider:
            os.environ["PROCESSING_STT_PROVIDER"] = args.provider
        if args.model:
            os.environ["PROCESSING_STT_MODEL_PATH"] = args.model
        from classor_processing.config import get_settings

        if hasattr(get_settings, "cache_clear"):
            get_settings.cache_clear()
    return get_stt_provider()


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    audio_files = collect_audio_files(args.audio, args.audio_dir)
    reference_files: dict[str, Path] = {}
    for path in args.reference:
        reference_files[path.stem] = path
    if args.reference_dir is not None:
        for path in sorted(args.reference_dir.glob("*.txt")):
            reference_files[path.stem] = path
    glossary_terms = load_glossary_terms(args.glossary)
    provider = _build_provider(args)

    results: list[AudioResult] = []
    for audio in audio_files:
        print(f"Evaluating {audio.name} ...", flush=True)
        result = asyncio.run(
            evaluate_file(
                audio,
                provider=provider,
                language=args.language,
                glossary_terms=glossary_terms,
                reference=_resolve_reference(audio, reference_files),
            )
        )
        results.append(result)
        scored_text = (
            f"wer={result.wer:.3f} cer={result.cer:.3f} rtf={result.rtf:.3f}"
            if result.wer is not None
            else f"rtf={result.rtf:.3f}"
        )
        print(f"  {scored_text}")

    report = render_report(results, args.provider or "configured")
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(report, encoding="utf-8")
    print(f"Report written to {args.report}")

    if args.json is not None:
        payload = {
            "provider": args.provider or "configured",
            "results": [
                {
                    "audio": result.audio.name,
                    "duration_s": result.duration_s,
                    "processing_s": result.processing_s,
                    "rtf": result.rtf,
                    "provider": result.provider,
                    "model_version": result.model_version,
                    "wer": result.wer,
                    "cer": result.cer,
                    "term_accuracy": result.term_accuracy,
                    "missed_terms": result.missed_terms,
                    "segments": result.segment_count,
                }
                for result in results
            ],
        }
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
