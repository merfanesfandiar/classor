"""Transcript correction: deterministic (Layer 1) + LLM-assisted (Layer 2)."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, replace
from difflib import SequenceMatcher
from typing import Any

from classor_processing.providers.llm import LlmProvider, get_llm_provider
from classor_processing.providers.stt import Segment

# ---- Layer 1: deterministic correction ----

_ARABIC_TO_PERSIAN = str.maketrans(
    {
        "ي": "ی",  # Arabic yeh -> Persian yeh
        "ى": "ی",  # Arabic alef maksura -> Persian yeh
        "ك": "ک",  # Arabic kaf -> Persian kaf
        "ة": "ه",  # Arabic teh marbuta -> Persian heh
        "ـ": "",  # tatweel
        "٠": "۰",
        "١": "۱",
        "٢": "۲",
        "٣": "۳",
        "٤": "۴",
        "٥": "۵",
        "٦": "۶",
        "٧": "۷",
        "٨": "۸",
        "٩": "۹",
        "\u200b": "",  # zero-width space
        "\ufeff": "",
    }
)

_PERSIAN_LETTER = r"[\u0621-\u063a\u0641-\u064a\u0670-\u06d3]"
_PERSIAN_PUNCT = "،؛؟!"


def normalize_persian(text: str) -> str:
    """Layer 1a: deterministic Persian text normalization.

    - Unify Arabic/Persian yeh, kaf, heh and Arabic-Indic digits
    - Normalize ZWNJ around common Persian prefixes and plural suffix
    - Fix spacing around Persian punctuation without touching decimals
    - Collapse whitespace
    """
    text = text.translate(_ARABIC_TO_PERSIAN)
    text = text.replace("‌‌", "‌").replace(" ‌", "‌").replace("‌ ", "‌")

    # Common prefixes written with a space instead of a half-space.
    text = re.sub(
        rf"(^|\s)(نمی|می|بی|نا)\s+(?={_PERSIAN_LETTER})",
        r"\1\2‌",
        text,
    )
    # Plural "ها" separated from the noun.
    text = re.sub(
        rf"({_PERSIAN_LETTER})\s+ها(?=(?:ی|یم|یت|یش|مان|تان|شان)?(?:\s|$|[{_PERSIAN_PUNCT}.]))",
        r"\1‌ها",
        text,
    )
    text = re.sub(r"\s+‌", "‌", text)
    text = re.sub(r"‌\s+", "‌", text)
    text = re.sub(r"‌+", "‌", text)

    text = re.sub(r"\s+", " ", text).strip()

    # No space before Persian punctuation; one space after unless end/closing.
    text = re.sub(rf"\s+([{_PERSIAN_PUNCT}])", r"\1", text)
    text = re.sub(rf"([{_PERSIAN_PUNCT}])(?=\S)", r"\1 ", text)
    # Latin sentence punctuation: never break decimals or abbreviations like e.g.
    text = re.sub(r"\s+\.", ".", text)
    text = re.sub(r"\.(?=[^\s.\d])", ". ", text)
    text = re.sub(r"\s+:", ":", text)
    text = re.sub(r":(?=[^\s\d/])", ": ", text)
    text = re.sub(r"\s+!", "!", text)
    text = re.sub(r"!(?=\S)", "! ", text)
    text = re.sub(r"\s+\?", "?", text)
    text = re.sub(r"\?(?=\S)", "? ", text)
    text = re.sub(r" {2,}", " ", text)
    return text.strip()


def _glossary_pattern(mis: str) -> re.Pattern[str]:
    return re.compile(
        r"(?<![\w\u0600-\u06FF])" + re.escape(mis) + r"(?![\w\u0600-\u06FF])",
        re.IGNORECASE,
    )


def _literal_replacer(value: str) -> Callable[[re.Match[str]], str]:
    """Build a replacement callable that never interprets backreferences."""

    def replace_match(_match: re.Match[str]) -> str:
        return value

    return replace_match


def glossary_replace(text: str, glossary: list[tuple[str, list[str]]]) -> str:
    """Layer 1b: glossary replacement respecting word boundaries.

    Longer mis-transcriptions are applied first so a short wrong form never
    corrupts a longer one. Replacement is literal (no regex backreferences).
    """
    replacements: list[tuple[str, str]] = []
    for canonical, mis_list in glossary:
        canonical_text = canonical.strip()
        if not canonical_text:
            continue
        for mis in mis_list:
            mis_text = mis.strip()
            if not mis_text or mis_text.casefold() == canonical_text.casefold():
                continue
            replacements.append((mis_text, canonical_text))
    replacements.sort(key=lambda item: len(item[0]), reverse=True)
    for mis_text, canonical_text in replacements:
        text = _glossary_pattern(mis_text).sub(_literal_replacer(canonical_text), text)
    return text


def _mark_uncertain(segment: Segment) -> Segment:
    low_confidence = segment.confidence is not None and segment.confidence < 0.65
    return replace(segment, uncertain=segment.uncertain or low_confidence)


def deterministic_correct(
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
) -> list[Segment]:
    """Apply Layer 1 correction to all segments, preserving timestamps."""
    glossary = glossary or []
    result: list[Segment] = []
    for seg in segments:
        text = normalize_persian(seg.text)
        text = glossary_replace(text, glossary)
        result.append(
            _mark_uncertain(
                replace(
                    seg,
                    text=text,
                    uncertain=seg.uncertain,
                )
            )
        )
    return result


# ---- Layer 2: LLM-assisted correction ----

CORRECTION_PROMPT_VERSION = "correction/v2"

CORRECTION_SYSTEM_PROMPT = """You are a transcript correction assistant for Persian university lectures.

RULES (strictly enforced):
1. Fix only speech-recognition errors, spacing, punctuation and technical terminology.
2. Use the provided glossary for canonical spellings and keep English technical terms in Latin script.
3. NEVER add, remove, summarize, explain, or invent content. Keep the speaker's wording and meaning.
4. Keep the exact segment structure and order. Return exactly one corrected line per input segment.
5. You MUST NOT change whether a line has [?]; leave any segment that appears genuinely uncertain unchanged and append [?] to flag it.
6. Preserve all numbers, names and proper nouns unless clearly misrecognized.
7. Preserve timestamps implicitly by outputting lines in the same order; do not emit timestamps.

Output format: return ONLY JSON matching {"lines": ["...", "..."]} with exactly the same number of lines as the input segments.
Do not add commentary, explanations, markdown or code fences."""


@dataclass
class CorrectionResult:
    segments: list[Segment]
    raw_segments: list[Segment]
    method: str  # "deterministic" or "llm"
    llm_rejected: bool = False
    rejection_reason: str = ""


def _edit_distance_ratio(original: str, corrected: str) -> float:
    """Similarity ratio (0.0 = completely different, 1.0 = identical)."""
    return SequenceMatcher(None, original.strip(), corrected.strip()).ratio()


def validate_llm_output(
    original_segments: list[Segment],
    corrected_segments: list[Segment],
    max_change_ratio: float = 0.35,
) -> tuple[bool, str]:
    """Validate LLM correction output. Returns (is_valid, reason)."""
    if len(corrected_segments) != len(original_segments):
        return (
            False,
            f"segment count changed: {len(original_segments)} -> {len(corrected_segments)}",
        )

    for i, (orig, corr) in enumerate(zip(original_segments, corrected_segments, strict=False)):
        if orig.start_ms != corr.start_ms or orig.end_ms != corr.end_ms:
            return False, f"segment {i} timestamps changed"
        if not corr.text.strip():
            return False, f"segment {i} became empty"
        if orig.text.strip() == corr.text.strip():
            continue
        similarity = _edit_distance_ratio(orig.text, corr.text)
        if similarity < (1.0 - max_change_ratio):
            return False, f"segment {i} changed too much (similarity={similarity:.2f})"

    original_length = sum(len(seg.text.strip()) for seg in original_segments)
    corrected_length = sum(len(seg.text.strip()) for seg in corrected_segments)
    if original_length > 0:
        ratio = corrected_length / original_length
        if ratio < 0.75 or ratio > 1.35:
            return False, f"total length changed too much (ratio={ratio:.2f})"

    return True, ""


def _apply_uncertainty_markers(segments: list[Segment]) -> list[Segment]:
    result: list[Segment] = []
    for seg in segments:
        flagged = "[?]" in seg.text
        text = seg.text.replace("[?]", "").strip()
        result.append(
            _mark_uncertain(
                replace(
                    seg,
                    text=text or seg.text.replace("[?]", "").strip(),
                    uncertain=seg.uncertain or flagged,
                )
            )
        )
    return result


async def llm_correct(
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
    window_size: int = 10,
    *,
    llm: LlmProvider | None = None,
    max_change_ratio: float = 0.35,
) -> CorrectionResult:
    """Apply Layer 2 (LLM) correction with strict validation and fallback.

    Processes segments in context-aware windows. Any window that fails schema,
    count, timestamp or edit-distance validation rejects the whole LLM pass and
    falls back to the deterministic Layer 1 result.
    """
    glossary = glossary or []
    provider: Any = llm if llm is not None else get_llm_provider()

    layer1_segments = deterministic_correct(segments, glossary)

    corrected = list(layer1_segments)
    llm_rejected = False
    rejection_reason = ""

    glossary_hint = ""
    if glossary:
        glossary_hint = "Glossary (canonical <- mis-transcriptions):\n"
        for canonical, mis_list in glossary:
            glossary_hint += f"  {canonical} <- {', '.join(mis_list)}\n"

    for window_start in range(0, len(layer1_segments), window_size):
        window_end = min(window_start + window_size, len(layer1_segments))
        window = layer1_segments[window_start:window_end]

        user_prompt = f"{glossary_hint}\nSegments to correct ({len(window)} segments, cluster {window_start}):\n"
        for idx, seg in enumerate(window):
            user_prompt += f"{idx + 1}. {seg.text}\n"

        try:
            correction_schema: dict[str, object] = {
                "type": "object",
                "properties": {"lines": {"type": "array", "items": {"type": "string"}}},
                "required": ["lines"],
                "additionalProperties": False,
            }
            llm_result = await provider.generate_structured(
                CORRECTION_SYSTEM_PROMPT,
                user_prompt,
                schema=correction_schema,
                temperature=0.0,
            )
            llm_data = json.loads(llm_result.content)
            if not isinstance(llm_data, dict):
                raise ValueError("LLM output is not a JSON object")
            llm_lines = llm_data.get("lines")
            if not isinstance(llm_lines, list) or not all(
                isinstance(line, str) for line in llm_lines
            ):
                raise ValueError("LLM output lines must be an array of strings")

            if len(llm_lines) != len(window):
                llm_rejected = True
                rejection_reason = f"line count mismatch: {len(window)} -> {len(llm_lines)}"
                break

            window_corrected = []
            for i, seg in enumerate(window):
                raw_line = llm_lines[i].strip()
                flagged = "[?]" in raw_line
                clean_line = raw_line.replace("[?]", "").strip()
                window_corrected.append(
                    replace(seg, text=clean_line, uncertain=seg.uncertain or flagged)
                )
            is_valid, reason = validate_llm_output(
                window,
                window_corrected,
                max_change_ratio=max_change_ratio,
            )
            if not is_valid:
                llm_rejected = True
                rejection_reason = reason
                break

            for i, seg in enumerate(window_corrected):
                corrected[window_start + i] = seg
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            llm_rejected = True
            rejection_reason = f"LLM output invalid: {type(exc).__name__}"
            break
        except Exception as exc:  # provider/network errors fall back safely
            llm_rejected = True
            rejection_reason = f"LLM call failed: {type(exc).__name__}"
            break

    if llm_rejected:
        return CorrectionResult(
            segments=_apply_uncertainty_markers(layer1_segments),
            raw_segments=segments,
            method="deterministic",
            llm_rejected=True,
            rejection_reason=rejection_reason,
        )

    return CorrectionResult(
        segments=_apply_uncertainty_markers(corrected),
        raw_segments=segments,
        method="llm",
    )
