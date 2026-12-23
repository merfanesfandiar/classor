"""STT evaluation harness tests: metrics, report rendering, CLI."""

from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path

import pytest

from classor_processing.providers.stt import Segment, TranscriptionResult
from classor_processing.stt_eval import (
    AudioResult,
    compute_cer,
    compute_wer,
    evaluate_file,
    load_glossary_terms,
    main,
    normalize_for_scoring,
    render_report,
    side_by_side_diff,
    term_accuracy,
)


def _make_audio(path: str, seconds: float = 3.0) -> None:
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


class FakeSttProvider:
    def __init__(self, text: str, provider: str = "fake") -> None:
        self.text = text
        self.provider = provider

    async def transcribe(
        self,
        audio_path: str,
        *,
        language: str = "fa",
        glossary: list[str] | None = None,
        word_timestamps: bool = False,
    ) -> TranscriptionResult:
        del audio_path, glossary, word_timestamps
        return TranscriptionResult(
            segments=[Segment(start_ms=0, end_ms=1000, text=self.text)],
            language=language,
            provider=self.provider,
            model_version="fake-v1",
        )


def test_compute_wer_and_cer_perfect_and_partial() -> None:
    assert compute_wer("پشته یک ساختمان داده است", "پشته یک ساختمان داده است") == 0.0
    assert compute_wer("a b c", "a x c") == pytest.approx(1 / 3)
    assert compute_wer("a b", "a b c") == 0.5
    assert compute_cer("abc", "abc") == 0.0
    assert compute_cer("abc", "adc") == pytest.approx(1 / 3)
    assert compute_wer("", "") == 0.0
    assert compute_wer("", "word") == 1.0


def test_persian_normalization_removes_arabic_variant_noise() -> None:
    assert normalize_for_scoring("درخت دودویی جستجو") == normalize_for_scoring("درخت دودویی جستجو")
    assert normalize_for_scoring("مي‌كنيم") == normalize_for_scoring("می‌کنیم")
    assert normalize_for_scoring("سلام!") == "سلام"


def test_term_accuracy_counts_expected_terms_only() -> None:
    reference = "مرتب‌سازی سریع Quick Sort و پیچیدگی O(n) را بررسی می‌کنیم."
    hypothesis = "مرتب سازی سریع Quick Sort و پیچیدگی O of n را بررسی می کنیم."
    accuracy, matched, missed = term_accuracy(
        reference,
        hypothesis,
        ["Quick Sort", "O(n)", "پشته"],
    )
    assert accuracy == 0.5
    assert matched == ["Quick Sort"]
    assert missed == ["O(n)"]
    assert term_accuracy(reference, hypothesis, []) == (1.0, [], [])


def test_side_by_side_diff_marks_removed_and_added_words() -> None:
    diff = side_by_side_diff("پشته یک داده است", "پشته یک ساختمان داده است")
    assert "[-" not in diff
    assert "{+ساختمان+}" in diff
    removed = side_by_side_diff("پشته یک داده است", "پشته داده است")
    assert "[-یک-]" in removed


def test_load_glossary_terms_accepts_shapes(tmp_path: Path) -> None:
    list_path = tmp_path / "list.json"
    list_path.write_text(json.dumps(["الف", ["ب", ["غلط"]]]), encoding="utf-8")
    assert load_glossary_terms(list_path) == ["الف", "ب"]
    object_path = tmp_path / "object.json"
    object_path.write_text(json.dumps({"terms": [{"canonical": "الف"}, "ب"]}), encoding="utf-8")
    assert load_glossary_terms(object_path) == ["الف", "ب"]
    assert load_glossary_terms(None) == []


def test_evaluate_file_measures_rtf_and_metrics(tmp_path: Path) -> None:
    audio = tmp_path / "sample.wav"
    _make_audio(str(audio), seconds=2.0)
    reference = "پشته یک ساختمان داده است."
    result = asyncio.run(
        evaluate_file(
            audio,
            provider=FakeSttProvider("پشته یک ساختمان داده است."),
            language="fa",
            glossary_terms=["پشته"],
            reference=reference,
        )
    )
    assert result.wer == 0.0
    assert result.cer == 0.0
    assert result.term_accuracy == 1.0
    assert result.duration_s == pytest.approx(2.0, abs=0.2)
    assert result.rtf > 0.0
    assert result.rtf == pytest.approx(result.processing_s / result.duration_s)


def test_render_report_includes_metrics_and_diff() -> None:
    result = AudioResult(
        audio=Path("sample.wav"),
        duration_s=10.0,
        processing_s=2.0,
        rtf=0.2,
        provider="fixture",
        model_version="",
        language="fa",
        hypothesis="سلام دنیا",
        segment_count=2,
        reference="سلام دنیا",
        wer=0.0,
        cer=0.0,
        term_accuracy=1.0,
        matched_terms=["دنیا"],
        missed_terms=[],
        diff="سلام دنیا",
    )
    report = render_report([result], "fixture")
    assert "# STT Evaluation Report" in report
    assert "Mean WER: 0.000" in report
    assert "RTF: 0.2000" in report
    assert "### Side-by-side diff" in report
    assert "سلام دنیا" in report


def test_render_report_shows_hypothesis_without_reference() -> None:
    result = AudioResult(
        audio=Path("sample.wav"),
        duration_s=5.0,
        processing_s=1.0,
        rtf=0.2,
        provider="mlx",
        model_version="tiny",
        language="fa",
        hypothesis="فقط فرضیه",
        segment_count=1,
        reference=None,
        wer=None,
        cer=None,
        term_accuracy=None,
        matched_terms=[],
        missed_terms=[],
        diff=None,
    )
    report = render_report([result], "mlx")
    assert "Mean WER" not in report
    assert "### Hypothesis" in report
    assert "فقط فرضیه" in report


def test_cli_writes_markdown_and_json_reports(
    tmp_path: Path, valid_env: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    audio = tmp_path / "data-structures.wav"
    _make_audio(str(audio), seconds=2.0)
    reference = tmp_path / "data-structures.txt"
    reference.write_text("متن مرجع آزمایشی", encoding="utf-8")
    report = tmp_path / "report.md"
    summary = tmp_path / "summary.json"
    monkeypatch.setenv("PROCESSING_STT_PROVIDER", "fixture")
    from classor_processing.config import get_settings

    if hasattr(get_settings, "cache_clear"):
        get_settings.cache_clear()
    exit_code = main(
        [
            "--audio",
            str(audio),
            "--reference",
            str(reference),
            "--provider",
            "fixture",
            "--report",
            str(report),
            "--json",
            str(summary),
        ]
    )
    assert exit_code == 0
    assert report.exists()
    assert "RTF:" in report.read_text(encoding="utf-8")
    payload = json.loads(summary.read_text(encoding="utf-8"))
    assert payload["provider"] == "fixture"
    assert len(payload["results"]) == 1
    assert payload["results"][0]["audio"] == "data-structures.wav"


def test_cli_rejects_missing_audio(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        main(["--audio", str(tmp_path / "missing.wav"), "--report", str(tmp_path / "r.md")])
