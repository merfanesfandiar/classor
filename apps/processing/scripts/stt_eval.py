#!/usr/bin/env python3
"""STT evaluation harness.

Usage:
    uv run python scripts/stt_eval.py --audio-dir ./samples --provider mlx --output report.md
    uv run python scripts/stt_eval.py --audio-dir ./samples \
        --provider fixture --glossary glossary.json

Reports WER, CER, technical-term accuracy, RTF, and a side-by-side diff.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from classor_processing.providers.stt import get_stt_provider


def compute_wer(reference: str, hypothesis: str) -> float:
    """Word error rate using edit distance."""
    ref_words = reference.split()
    hyp_words = hypothesis.split()
    if not ref_words:
        return 0.0 if not hyp_words else 1.0
    # Levenshtein distance on word lists
    d = [[0] * (len(hyp_words) + 1) for _ in range(len(ref_words) + 1)]
    for i in range(len(ref_words) + 1):
        d[i][0] = i
    for j in range(len(hyp_words) + 1):
        d[0][j] = j
    for i in range(1, len(ref_words) + 1):
        for j in range(1, len(hyp_words) + 1):
            cost = 0 if ref_words[i - 1] == hyp_words[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
    return d[len(ref_words)][len(hyp_words)] / len(ref_words)


def compute_cer(reference: str, hypothesis: str) -> float:
    """Character error rate."""
    if not reference:
        return 0.0 if not hypothesis else 1.0
    d = [[0] * (len(hypothesis) + 1) for _ in range(len(reference) + 1)]
    for i in range(len(reference) + 1):
        d[i][0] = i
    for j in range(len(hypothesis) + 1):
        d[0][j] = j
    for i in range(1, len(reference) + 1):
        for j in range(1, len(hypothesis) + 1):
            cost = 0 if reference[i - 1] == hypothesis[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
    return d[len(reference)][len(hypothesis)] / len(reference)


def term_accuracy(reference: str, hypothesis: str, glossary_terms: list[str]) -> float:
    """Fraction of glossary terms correctly produced in the hypothesis."""
    if not glossary_terms:
        return 1.0
    correct = 0
    for term in glossary_terms:
        if term.lower() in hypothesis.lower():
            correct += 1
    return correct / len(glossary_terms)


def side_by_side_diff(reference: str, hypothesis: str) -> str:
    """Simple side-by-side text diff."""
    ref_lines = reference.split("\n")
    hyp_lines = hypothesis.split("\n")
    lines = []
    max_lines = max(len(ref_lines), len(hyp_lines))
    for i in range(max_lines):
        r = ref_lines[i] if i < len(ref_lines) else ""
        h = hyp_lines[i] if i < len(hyp_lines) else ""
        marker = " " if r == h else "≠"
        lines.append(f"{marker} REF: {r}")
        lines.append(f"  HYP: {h}")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="STT evaluation harness")
    parser.add_argument("--audio-dir", required=True, help="Directory with audio files")
    parser.add_argument("--provider", default="fixture", help="STT provider: fixture, mlx, cuda")
    parser.add_argument("--glossary", help="JSON file with glossary terms")
    parser.add_argument("--output", default="stt-eval-report.md", help="Output report file")
    parser.add_argument("--reference-dir", help="Directory with reference transcripts (.txt)")
    args = parser.parse_args()

    audio_dir = Path(args.audio_dir)
    audio_files = sorted(
        list(audio_dir.glob("*.wav"))
        + list(audio_dir.glob("*.mp3"))
        + list(audio_dir.glob("*.m4a"))
    )

    glossary_terms: list[str] = []
    if args.glossary:
        glossary_data = json.loads(Path(args.glossary).read_text())
        glossary_terms = [t["canonical"] for t in glossary_data.get("terms", [])]

    # Set provider via env
    import os

    os.environ["PROCESSING_STT_PROVIDER"] = args.provider

    provider = get_stt_provider()

    report_lines = ["# STT Evaluation Report", "", f"Provider: {args.provider}", ""]

    total_wer = 0.0
    total_cer = 0.0
    total_term_acc = 0.0
    total_rtf = 0.0
    count = 0

    for audio_file in audio_files:
        print(f"Processing: {audio_file.name}")
        start = time.time()
        result = __import__("asyncio").run(provider.transcribe(str(audio_file)))
        elapsed = time.time() - start

        hypothesis = " ".join(s.text for s in result.segments)

        # Load reference if available
        reference = ""
        if args.reference_dir:
            ref_path = Path(args.reference_dir) / (audio_file.stem + ".txt")
            if ref_path.exists():
                reference = ref_path.read_text().strip()

        # Audio duration
        import subprocess

        probe = subprocess.run(  # noqa: S603
            ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", str(audio_file)],  # noqa: S607
            capture_output=True,
            text=True,
        )
        duration = 1.0
        if probe.returncode == 0:
            import json as _json

            duration = float(_json.loads(probe.stdout).get("format", {}).get("duration", 1))

        rtf = elapsed / duration if duration > 0 else 0.0

        wer = compute_wer(reference, hypothesis) if reference else 0.0
        cer = compute_cer(reference, hypothesis) if reference else 0.0
        ta = term_accuracy(reference, hypothesis, glossary_terms)

        total_wer += wer
        total_cer += cer
        total_term_acc += ta
        total_rtf += rtf
        count += 1

        report_lines.append(f"## {audio_file.name}")
        report_lines.append(f"- Duration: {duration:.1f}s")
        report_lines.append(f"- Processing time: {elapsed:.1f}s")
        report_lines.append(f"- RTF: {rtf:.3f}")
        if reference:
            report_lines.append(f"- WER: {wer:.3f}")
            report_lines.append(f"- CER: {cer:.3f}")
            report_lines.append(f"- Term accuracy: {ta:.3f}")
            report_lines.append("")
            report_lines.append("### Diff")
            report_lines.append("```")
            report_lines.append(side_by_side_diff(reference, hypothesis))
            report_lines.append("```")
        report_lines.append("")

    if count > 0:
        report_lines.append("## Summary")
        report_lines.append(f"- Files processed: {count}")
        if args.reference_dir and any(Path(args.reference_dir).glob("*.txt")):
            report_lines.append(f"- Average WER: {total_wer / count:.3f}")
            report_lines.append(f"- Average CER: {total_cer / count:.3f}")
            report_lines.append(f"- Average term accuracy: {total_term_acc / count:.3f}")
        report_lines.append(f"- Average RTF: {total_rtf / count:.3f}")

    Path(args.output).write_text("\n".join(report_lines))
    print(f"Report written to {args.output}")


if __name__ == "__main__":
    main()
