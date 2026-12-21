"""Transcript correction: deterministic (Layer 1) + LLM-assisted (Layer 2)."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from difflib import SequenceMatcher

from classor_processing.providers.llm import get_llm_provider
from classor_processing.providers.stt import Segment

# ---- Layer 1: deterministic correction ----

# Persian/Arabic character normalization
_ARABIC_TO_PERSIAN = str.maketrans(
    {
        "ي": "ی",  # Arabic yeh -> Persian yeh
        "ك": "ک",  # Arabic kaf -> Persian kaf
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
    }
)


def normalize_persian(text: str) -> str:
    """Layer 1a: Persian text normalization.

    - Unify Arabic/Persian yeh and kaf
    - Normalize half-spaces (ZWNJ) around Persian compounds
    - Fix spacing around punctuation
    - Unify digit convention (Persian digits per DESIGN.md)
    """
    text = text.translate(_ARABIC_TO_PERSIAN)
    # Normalize whitespace
    text = re.sub(r"\s+", " ", text).strip()
    # Fix half-space before common Persian suffixes (mi-, na-, be-, etc.)
    # This is a simplified heuristic; full implementation would use a dictionary.
    text = re.sub(r" (می|نمی|بی|نا)\s", r" \1‌", text)
    # Fix spacing around punctuation: no space before, one space after
    text = re.sub(r"\s*([،؛:!?])\s*", r"\1 ", text)
    text = re.sub(r"\s*\.\s*", ". ", text)
    # Remove double spaces
    return re.sub(r"  +", " ", text).strip()


def glossary_replace(text: str, glossary: list[tuple[str, list[str]]]) -> str:
    """Layer 1b: glossary-based replacement respecting word boundaries.

    glossary: list of (canonical, [mis-transcriptions])
    Returns text with mis-transcriptions replaced by canonical forms.
    """
    for canonical, mis_list in glossary:
        for mis in mis_list:
            # Word-boundary aware replacement (case-insensitive for Latin terms)
            pattern = r"(?<!\w)" + re.escape(mis) + r"(?!\w)"
            text = re.sub(pattern, canonical, text, flags=re.IGNORECASE)
    return text


def deterministic_correct(
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
) -> list[Segment]:
    """Apply Layer 1 correction to all segments."""
    glossary = glossary or []
    result = []
    for seg in segments:
        text = normalize_persian(seg.text)
        text = glossary_replace(text, glossary)
        result.append(
            Segment(
                start_ms=seg.start_ms,
                end_ms=seg.end_ms,
                text=text,
                confidence=seg.confidence,
                language=seg.language,
            )
        )
    return result


# ---- Layer 2: LLM-assisted correction ----

CORRECTION_PROMPT_VERSION = "v1"

CORRECTION_SYSTEM_PROMPT = """You are a transcript correction assistant for Persian university lectures.

RULES (strictly enforced):
1. Fix speech-recognition errors and terminology using the provided glossary and surrounding context.
2. NEVER add, remove, summarize, or invent content. Keep the original meaning and the speaker's phrasing.
3. Keep the segment structure: do not merge, split, or reorder segments.
4. Write English technical terms in Latin script (not transliterated into Persian).
5. Leave anything uncertain unchanged and mark it with [?].
6. Do not change timestamps.
7. Preserve all numbers, names, and proper nouns unless clearly misrecognized.

Output format: return ONLY the corrected text for each segment, one per line, in the same order.
Do not add commentary, explanations, or markdown."""


@dataclass
class CorrectionResult:
    segments: list[Segment]
    raw_segments: list[Segment]
    method: str  # "deterministic" or "llm"
    llm_rejected: bool = False
    rejection_reason: str = ""


def _edit_distance_ratio(original: str, corrected: str) -> float:
    """Compute similarity ratio (0.0 = completely different, 1.0 = identical)."""
    return SequenceMatcher(None, original, corrected).ratio()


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

    total_original = sum(len(s.text) for s in original_segments)
    sum(len(s.text) for s in corrected_segments)
    if total_original == 0:
        return True, ""

    # Check per-segment change ratio
    for i, (orig, corr) in enumerate(zip(original_segments, corrected_segments, strict=False)):
        if orig.text.strip() == corr.text.strip():
            continue
        ratio = _edit_distance_ratio(orig.text, corr.text)
        if ratio < (1.0 - max_change_ratio):
            return False, f"segment {i} changed too much (similarity={ratio:.2f})"

    # Check timestamps unchanged
    for i, (orig, corr) in enumerate(zip(original_segments, corrected_segments, strict=False)):
        if orig.start_ms != corr.start_ms or orig.end_ms != corr.end_ms:
            return False, f"segment {i} timestamps changed"

    return True, ""


async def llm_correct(
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
    window_size: int = 10,
) -> CorrectionResult:
    """Apply Layer 2 (LLM) correction with validation and fallback.

    Processes segments in context-aware windows. Validates each window's output.
    Falls back to deterministic result if validation fails.
    """
    glossary = glossary or []
    llm = get_llm_provider()

    # Layer 1 first (always applied)
    layer1_segments = deterministic_correct(segments, glossary)

    # Build windows
    corrected = list(layer1_segments)
    llm_rejected = False
    rejection_reason = ""

    for window_start in range(0, len(layer1_segments), window_size):
        window_end = min(window_start + window_size, len(layer1_segments))
        window = layer1_segments[window_start:window_end]

        # Build glossary hint
        glossary_hint = ""
        if glossary:
            glossary_hint = "\nGlossary (canonical <- mis-transcriptions):\n"
            for canonical, mis_list in glossary:
                glossary_hint += f"  {canonical} <- {', '.join(mis_list)}\n"

        user_prompt = f"{glossary_hint}\nSegments to correct:\n"
        for seg in window:
            user_prompt += f"{seg.text}\n"

        try:
            correction_schema: dict[str, object] = {
                "type": "object",
                "properties": {"lines": {"type": "array", "items": {"type": "string"}}},
                "required": ["lines"],
                "additionalProperties": False,
            }
            llm_result = await llm.generate_structured(
                CORRECTION_SYSTEM_PROMPT,
                user_prompt,
                schema=correction_schema,
                temperature=0.0,
            )
            llm_data = json.loads(llm_result.content)
            llm_lines = llm_data["lines"]

            if len(llm_lines) != len(window):
                llm_rejected = True
                rejection_reason = f"line count mismatch: {len(window)} -> {len(llm_lines)}"
                break

            # Build corrected segments for this window
            window_corrected = []
            for i, seg in enumerate(window):
                window_corrected.append(
                    Segment(
                        start_ms=seg.start_ms,
                        end_ms=seg.end_ms,
                        text=llm_lines[i],
                        confidence=seg.confidence,
                        language=seg.language,
                    )
                )

            # Validate
            is_valid, reason = validate_llm_output(window, window_corrected)
            if not is_valid:
                llm_rejected = True
                rejection_reason = reason
                break

            # Apply correction
            for i, seg in enumerate(window_corrected):
                corrected[window_start + i] = seg
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            llm_rejected = True
            rejection_reason = f"LLM output invalid: {exc}"
            break
        except Exception as e:
            llm_rejected = True
            rejection_reason = str(e)
            break

    if llm_rejected:
        # Fall back to Layer 1 result
        return CorrectionResult(
            segments=layer1_segments,
            raw_segments=segments,
            method="deterministic",
            llm_rejected=True,
            rejection_reason=rejection_reason,
        )

    return CorrectionResult(
        segments=corrected,
        raw_segments=segments,
        method="llm",
    )
