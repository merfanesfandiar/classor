"""Golden tests for transcript correction."""

import json
from pathlib import Path

from classor_processing.pipeline.corrector import (
    deterministic_correct,
    normalize_persian,
    validate_llm_output,
)
from classor_processing.providers.stt import Segment

FIXTURES = Path(__file__).parent.parent / "fixtures" / "stt"


def test_normalize_persian_arabic_yeh_kaf() -> None:
    assert normalize_persian("كلاس يك") == "کلاس یک"


def test_glossary_replacement_word_boundary() -> None:
    from classor_processing.pipeline.corrector import glossary_replace

    result = glossary_replace("پشته LIFO است", [("LIFO", ["لیفو"])])
    # LIFO should not be replaced since it's already canonical
    assert "LIFO" in result


def test_deterministic_correct_applies_normalization() -> None:
    segs = [Segment(start_ms=0, end_ms=1000, text="كلاس  يك")]
    result = deterministic_correct(segs)
    assert result[0].text == "کلاس یک"


def test_validate_llm_output_rejects_segment_count_change() -> None:
    orig = [Segment(start_ms=0, end_ms=1000, text="hello")]
    corr = [
        Segment(start_ms=0, end_ms=500, text="hello"),
        Segment(start_ms=500, end_ms=1000, text="world"),
    ]
    valid, reason = validate_llm_output(orig, corr)
    assert not valid
    assert "segment count" in reason


def test_validate_llm_output_rejects_timestamp_change() -> None:
    orig = [Segment(start_ms=0, end_ms=1000, text="hello")]
    corr = [Segment(start_ms=100, end_ms=1000, text="hello")]
    valid, reason = validate_llm_output(orig, corr)
    assert not valid
    assert "timestamps changed" in reason


def test_validate_llm_output_rejects_over_edit() -> None:
    orig = [Segment(start_ms=0, end_ms=1000, text="this is a long sentence with many words")]
    corr = [Segment(start_ms=0, end_ms=1000, text="completely different text here")]
    valid, reason = validate_llm_output(orig, corr, max_change_ratio=0.35)
    assert not valid
    assert "changed too much" in reason


def test_validate_llm_output_accepts_minor_fix() -> None:
    orig = [Segment(start_ms=0, end_ms=1000, text="the derivitive is wrong")]
    corr = [Segment(start_ms=0, end_ms=1000, text="the derivative is wrong")]
    valid, reason = validate_llm_output(orig, corr)
    assert valid
    assert reason == ""


def test_fixture_transcripts_load() -> None:
    for name in ["data-structures", "calculus", "physics"]:
        path = FIXTURES / f"{name}.json"
        assert path.exists(), f"Missing fixture: {path}"
        data = json.loads(path.read_text())
        assert len(data["segments"]) >= 5
        for seg in data["segments"]:
            assert "start_ms" in seg
            assert "end_ms" in seg
            assert "text" in seg
            assert seg["end_ms"] > seg["start_ms"]
