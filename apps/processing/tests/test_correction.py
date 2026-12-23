"""Golden tests for transcript correction."""

import asyncio
import json
from pathlib import Path
from typing import cast

import pytest

from classor_processing.pipeline.corrector import (
    deterministic_correct,
    llm_correct,
    normalize_persian,
    validate_llm_output,
)
from classor_processing.providers.llm import LlmProvider, LlmResult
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


CORRECTIONS = Path(__file__).parent.parent / "fixtures" / "corrections"


def _load_correction_fixture(name: str) -> dict[str, object]:
    return json.loads((CORRECTIONS / f"{name}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", ["data-structures", "calculus", "physics"])
def test_golden_persian_lecture_fixtures(name: str) -> None:
    fixture = _load_correction_fixture(name)
    raw_glossary = cast(list[list[object]], fixture["glossary"])
    glossary = [
        (str(canonical), [str(item) for item in cast(list[object], mis)])
        for canonical, mis in raw_glossary
    ]
    expected = cast(list[dict[str, object]], fixture["segments"])
    raw_segments = [
        Segment(
            start_ms=int(str(item["start_ms"])),
            end_ms=int(str(item["end_ms"])),
            text=str(item["text"]),
            confidence=float(str(item["confidence"])),
        )
        for item in expected
    ]
    corrected = deterministic_correct(raw_segments, glossary)
    assert len(corrected) == len(expected)
    for got, want in zip(corrected, expected, strict=True):
        assert got.start_ms == want["start_ms"]
        assert got.end_ms == want["end_ms"]
        assert got.text == want["expected"]
        assert got.uncertain is want["expected_uncertain"]


class _ScriptedLlm:
    """Fake corrector LLM returning a scripted list of lines."""

    def __init__(self, lines_factory: object) -> None:
        self.lines_factory = lines_factory
        self.calls = 0

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None = None,
        temperature: float = 0.0,
    ) -> LlmResult:
        del system_prompt, user_prompt, schema, temperature
        self.calls += 1
        factory = cast(object, self.lines_factory)
        lines = cast(list[str], factory(self.calls)) if callable(factory) else []
        return LlmResult(
            content=json.dumps({"lines": lines}),
            input_tokens=10,
            output_tokens=10,
            provider="fake",
            model="fake",
        )


def test_llm_correction_accepts_minor_fixes() -> None:
    raw = [Segment(start_ms=0, end_ms=5000, text="اين يك جملهٔ آموزشي است.", confidence=0.9)]
    llm = _ScriptedLlm(lambda _call: ["این یک جملهٔ آموزشی است."])
    result = asyncio.run(llm_correct(raw, [], llm=cast(LlmProvider, llm)))
    assert result.method == "llm"
    assert result.llm_rejected is False
    assert result.segments[0].text == "این یک جملهٔ آموزشی است."
    assert result.segments[0].start_ms == 0
    assert result.segments[0].end_ms == 5000
    assert result.raw_segments[0].text == "اين يك جملهٔ آموزشي است."


def test_llm_correction_rejects_fabricated_over_edit() -> None:
    raw = [
        Segment(
            start_ms=0,
            end_ms=5000,
            text="پشته یک ساختمان دادهٔ LIFO است و عملیات push و pop دارد.",
            confidence=0.9,
        )
    ]
    llm = _ScriptedLlm(lambda _call: ["در این جلسه دربارهٔ تاریخ ایران و جنگ‌های جهانی صحبت شد."])
    result = asyncio.run(llm_correct(raw, [], llm=cast(LlmProvider, llm)))
    assert result.llm_rejected is True
    assert result.method == "deterministic"
    assert "changed too much" in result.rejection_reason
    # Falls back to the deterministic text, never the fabricated content.
    assert result.segments[0].text == raw[0].text


def test_llm_correction_rejects_wrong_line_count() -> None:
    raw = [
        Segment(start_ms=0, end_ms=1000, text="جملهٔ اول"),
        Segment(start_ms=1000, end_ms=2000, text="جملهٔ دوم"),
    ]
    llm = _ScriptedLlm(lambda _call: ["فقط یک خط"])
    result = asyncio.run(llm_correct(raw, [], llm=cast(LlmProvider, llm)))
    assert result.llm_rejected is True
    assert result.method == "deterministic"
    assert [seg.text for seg in result.segments] == ["جملهٔ اول", "جملهٔ دوم"]


def test_llm_correction_marks_uncertain_flag() -> None:
    raw = [Segment(start_ms=0, end_ms=1000, text="متن نامطمئن", confidence=0.9)]
    llm = _ScriptedLlm(lambda _call: ["متن نامطمئن [?]"])
    result = asyncio.run(llm_correct(raw, [], llm=cast(LlmProvider, llm)))
    assert result.method == "llm"
    assert result.segments[0].uncertain is True
    assert "[?]" not in result.segments[0].text
