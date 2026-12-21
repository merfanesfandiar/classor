"""Note generation pipeline.

Turns a corrected lecture transcript into a validated, block-based
`NoteDocument`. Stages:

1. Preprocess   — drop administrative chatter (deterministic heuristic).
2. Outline      — one LLM call: coherent contiguous topics over the segments.
3. Sections     — one LLM call per topic: draft blocks with origin/sourceRefs.
4. Normalize    — stable ids, source reference ranges clamped to the section,
                  defaults for missing fields, unknown keys dropped.
5. Validate     — per-block schema validation; LaTeX structural check;
                  diagram node/edge limits.
6. Faithfulness — coverage of every active segment; added-content ratio cap;
                  the added-explanations toggle is enforced, not trusted.
7. Assemble     — `NoteDocument` with provenance metadata and token/cost usage.

Every LLM call goes through `CachingLlmProvider`, keyed by the exact prompt and
schema, so a run killed halfway can be restarted and resumes from the first
unfinished call. Token usage is charged to a `TokenBudget`; exceeding the
per-lecture limit stops immediately with `BudgetExceededError`.

All LLM output is untrusted data: JSON is parsed and schema-validated, never
rendered as HTML. Invalid individual blocks are dropped with a warning; a
malformed or truncated response fails the stage so the job can be retried from
cache.
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass
from datetime import UTC, datetime

from pydantic import TypeAdapter, ValidationError

from classor_processing.config import get_settings
from classor_processing.pipeline.budget import TokenBudget
from classor_processing.pipeline.llm_cache import (
    CachingLlmProvider,
    DiskLlmCache,
    LlmCallCache,
    MemoryLlmCache,
)
from classor_processing.pipeline.prompts import (
    OUTLINE_SYSTEM_PROMPT,
    PROMPT_TEMPLATE_VERSION,
    SECTION_SYSTEM_PROMPT,
    build_outline_prompt,
    build_section_prompt,
    format_segments,
)
from classor_processing.providers.llm import LlmProvider, get_llm_provider
from classor_processing.providers.stt import Segment
from classor_processing.schemas.note import Block, NoteDocument

# ---------------------------------------------------------------------------
# Errors and results
# ---------------------------------------------------------------------------


class NoteGenerationError(Exception):
    """A generation stage failed for a reason safe to report by code.

    Never carries transcript or model text; the web app maps `code` to a calm
    Persian message.
    """

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass
class PipelineResult:
    note_document: NoteDocument
    token_usage: dict[str, int]
    estimated_cost_usd: float
    timings_ms: dict[str, float]
    model: str
    gateway: str
    prompt_template_version: str
    warnings: list[str]
    coverage_ratio: float
    added_ratio: float
    fresh_calls: int
    cached_calls: int


@dataclass
class SectionResult:
    blocks: list[dict[str, object]]
    token_usage: dict[str, int]
    estimated_cost_usd: float
    warnings: list[str]
    fresh_calls: int
    cached_calls: int


@dataclass(frozen=True)
class IndexedSegment:
    """A transcript segment paired with its original stored index."""

    index: int
    segment: Segment


@dataclass(frozen=True)
class Topic:
    title: str
    summary: str
    start: int  # index into the active (non-chitchat) list
    end: int


@dataclass(frozen=True)
class _SectionRange:
    transcript_id: str
    start_ms: int
    end_ms: int
    segments: list[IndexedSegment]


class _IdCounter:
    def __init__(self) -> None:
        self._value = 0

    def next(self) -> str:
        self._value += 1
        return f"b{self._value}"


# ---------------------------------------------------------------------------
# Stage 1: Preprocess
# ---------------------------------------------------------------------------

CHITCHAT_KEYWORDS = (
    "سلام",
    "سلام دوستان",
    "خوش آمدید",
    "مرحبا",
    "hello",
    "hi",
    "attendance",
    "حضور",
    "غیاب",
    "microphone",
    "میکروفون",
    "صدا",
    "آنلاین",
)


def is_chitchat(text: str) -> bool:
    """Conservative heuristic: short administrative lines, never real content.

    Deliberately requires BOTH a short line and an admin keyword so a substantive
    sentence that opens with «سلام» is kept.
    """
    normalized = text.strip().lower()
    if not normalized:
        return True
    return len(normalized) < 20 and any(keyword in normalized for keyword in CHITCHAT_KEYWORDS)


def preprocess(segments: list[Segment]) -> tuple[list[IndexedSegment], list[int]]:
    """Return active segments with original indices, plus skipped indices."""
    active: list[IndexedSegment] = []
    skipped: list[int] = []
    for index, segment in enumerate(segments):
        if is_chitchat(segment.text):
            skipped.append(index)
        else:
            active.append(IndexedSegment(index=index, segment=segment))
    return active, skipped


# ---------------------------------------------------------------------------
# JSON schemas sent to the LLM (draft shapes; final validation is Pydantic)
# ---------------------------------------------------------------------------

OUTLINE_SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {
        "topics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "startSegmentIndex": {"type": "integer"},
                    "endSegmentIndex": {"type": "integer"},
                    "summary": {"type": "string"},
                },
                "required": ["title", "startSegmentIndex", "endSegmentIndex"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["topics"],
    "additionalProperties": False,
}

_SOURCE_REF_DRAFT: dict[str, object] = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "startMs": {"type": "integer"},
            "endMs": {"type": "integer"},
        },
        "required": ["startMs", "endMs"],
        "additionalProperties": False,
    },
}

SECTION_SCHEMA: dict[str, object] = {
    "type": "array",
    "items": {
        "type": "object",
        "required": ["type", "origin", "sourceRefs", "uncertain"],
        "properties": {
            "type": {
                "enum": [
                    "heading",
                    "paragraph",
                    "list",
                    "definition",
                    "theoremRule",
                    "example",
                    "displayFormula",
                    "callout",
                    "table",
                    "diagram",
                    "codeBlock",
                    "collapsibleDetails",
                    "divider",
                ]
            },
            "origin": {"enum": ["lecture", "added"]},
            "sourceRefs": _SOURCE_REF_DRAFT,
            "uncertain": {"type": "boolean"},
            "level": {"type": "integer"},
            "text": {"type": "string"},
            "inlines": {"type": "array", "items": {"type": "object"}},
            "ordered": {"type": "boolean"},
            "items": {"type": "array", "items": {"type": "object"}},
            "term": {"type": "string"},
            "definition": {"type": "string"},
            "title": {"type": "string"},
            "statement": {"type": "string"},
            "proof": {"type": "string"},
            "proofCollapsible": {"type": "boolean"},
            "solution": {"type": "array", "items": {"type": "string"}},
            "latex": {"type": "string"},
            "derivation": {"type": "array", "items": {"type": "string"}},
            "variant": {"enum": ["remember", "warning", "exam-tip", "tip"]},
            "columns": {"type": "array", "items": {"type": "string"}},
            "rows": {
                "type": "array",
                "items": {"type": "array", "items": {"type": "string"}},
            },
            "nodes": {"type": "array", "items": {"type": "object"}},
            "edges": {"type": "array", "items": {"type": "object"}},
            "layout": {"enum": ["flow", "list", "cycle"]},
            "language": {"type": "string"},
            "summary": {"type": "string"},
            "content": {"type": "array", "items": {"type": "object"}},
        },
        "additionalProperties": False,
    },
}

# Fields allowed per block type (besides the base fields). Unknown keys from
# the model are dropped before validation, never stored or rendered.
_BLOCK_FIELDS: dict[str, frozenset[str]] = {
    "heading": frozenset({"level", "text"}),
    "paragraph": frozenset({"inlines"}),
    "list": frozenset({"ordered", "items"}),
    "definition": frozenset({"term", "definition"}),
    "theoremRule": frozenset({"title", "statement", "proof", "proofCollapsible"}),
    "example": frozenset({"title", "statement", "solution"}),
    "displayFormula": frozenset({"latex", "derivation"}),
    "callout": frozenset({"variant", "text"}),
    "table": frozenset({"columns", "rows"}),
    "diagram": frozenset({"nodes", "edges", "layout"}),
    "codeBlock": frozenset({"language", "text"}),
    "collapsibleDetails": frozenset({"summary", "content"}),
    "divider": frozenset(),
}
_BASE_FIELDS = frozenset({"id", "type", "origin", "sourceRefs", "uncertain", "editedByUser"})

_BLOCK_ADAPTER: TypeAdapter[Block] = TypeAdapter(Block)

# ---------------------------------------------------------------------------
# Stage 4: normalization helpers
# ---------------------------------------------------------------------------


def _as_int(value: object) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return int(value)


def _as_positive_int(value: object) -> int | None:
    number = _as_int(value)
    return number if number is not None and number >= 0 else None


def _normalize_source_refs(
    raw: object,
    *,
    section: _SectionRange,
) -> list[dict[str, object]]:
    """Clamp draft time ranges into the section and derive segment indexes."""
    if not isinstance(raw, list):
        return []
    refs: list[dict[str, object]] = []
    seen: set[tuple[int, int]] = set()
    for item in raw[:8]:
        if not isinstance(item, dict):
            continue
        start = _as_positive_int(item.get("startMs"))
        end = _as_positive_int(item.get("endMs"))
        if start is None or end is None:
            continue
        start = max(section.start_ms, min(start, section.end_ms))
        end = max(section.start_ms, min(end, section.end_ms))
        if end <= start:
            continue
        key = (start, end)
        if key in seen:
            continue
        seen.add(key)
        indexes = [
            entry.index
            for entry in section.segments
            if entry.segment.end_ms > start and entry.segment.start_ms < end
        ]
        if not indexes:
            continue
        refs.append(
            {
                "transcriptId": section.transcript_id,
                "segmentIndexes": indexes,
                "startMs": start,
                "endMs": end,
            }
        )
    return refs


def _full_section_ref(section: _SectionRange) -> dict[str, object]:
    return {
        "transcriptId": section.transcript_id,
        "segmentIndexes": [entry.index for entry in section.segments],
        "startMs": section.start_ms,
        "endMs": section.end_ms,
    }


def _normalize_block(
    draft: object,
    *,
    section: _SectionRange,
    counter: _IdCounter,
    parent_origin: str | None = None,
) -> dict[str, object] | None:
    """Turn one draft block into a normalized candidate dict (or None)."""
    if not isinstance(draft, dict):
        return None
    block_type = draft.get("type")
    if not isinstance(block_type, str) or block_type not in _BLOCK_FIELDS:
        return None

    origin = draft.get("origin", parent_origin or "lecture")
    if origin not in ("lecture", "added"):
        return None

    uncertain = bool(draft.get("uncertain", False))
    refs = _normalize_source_refs(draft.get("sourceRefs"), section=section)
    if not refs:
        refs = [_full_section_ref(section)]
        if origin == "lecture":
            uncertain = True

    allowed = _BASE_FIELDS | _BLOCK_FIELDS[block_type]
    out: dict[str, object] = {key: value for key, value in draft.items() if key in allowed}
    out["id"] = counter.next()
    out["type"] = block_type
    out["origin"] = origin
    out["sourceRefs"] = refs
    out["uncertain"] = uncertain
    out["editedByUser"] = False

    if block_type == "list":
        raw_items = out.get("items")
        items: list[dict[str, object]] = []
        if isinstance(raw_items, list):
            for item in raw_items:
                nested = _normalize_block(
                    item,
                    section=section,
                    counter=counter,
                    parent_origin=origin if isinstance(origin, str) else None,
                )
                if nested is not None:
                    items.append(nested)
        out["items"] = items
    elif block_type == "collapsibleDetails":
        raw_content = out.get("content")
        content: list[dict[str, object]] = []
        if isinstance(raw_content, list):
            for item in raw_content:
                nested = _normalize_block(
                    item,
                    section=section,
                    counter=counter,
                    parent_origin=origin if isinstance(origin, str) else None,
                )
                if nested is not None:
                    content.append(nested)
        out["content"] = content

    return out


# ---------------------------------------------------------------------------
# LaTeX and diagram validation
# ---------------------------------------------------------------------------


def is_valid_latex(latex: str) -> bool:
    """Structural LaTeX check: balanced braces and math delimiters.

    This is not a full KaTeX parse. Full parsing happens at render time in the
    web app with KaTeX `trust: false` and `throwOnError: false`; this server
    check catches the common structural failures cheaply and marks anything
    suspicious so a deterministic fallback can be rendered instead.
    """
    if not latex or not latex.strip():
        return False
    if any(ord(ch) < 32 and ch not in "\t\n" for ch in latex):
        return False
    depth = 0
    for ch in latex:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth < 0:
                return False
    if depth != 0:
        return False
    # Unpaired math-mode delimiters are almost always a truncated formula.
    if latex.count("\\[") != latex.count("\\]"):
        return False
    if latex.count("\\(") != latex.count("\\)"):
        return False
    # A trailing lone backslash escapes nothing and will not parse.
    if latex.endswith("\\") and not latex.endswith("\\\\"):
        return False
    return True


MAX_DIAGRAM_NODES = 50
MAX_DIAGRAM_EDGES = 100
MAX_DIAGRAM_LABEL_LEN = 200


def validate_diagram(diagram: dict[str, object]) -> tuple[bool, str]:
    nodes = diagram.get("nodes", [])
    edges = diagram.get("edges", [])
    if not isinstance(nodes, list) or not isinstance(edges, list):
        return False, "nodes-or-edges-not-arrays"
    if len(nodes) > MAX_DIAGRAM_NODES:
        return False, "too-many-nodes"
    if len(edges) > MAX_DIAGRAM_EDGES:
        return False, "too-many-edges"
    node_ids: set[str] = set()
    for node in nodes:
        if not isinstance(node, dict):
            return False, "node-not-object"
        node_id = node.get("id")
        label = node.get("label")
        if not isinstance(node_id, str) or not node_id:
            return False, "node-id-missing"
        if node_id in node_ids:
            return False, "duplicate-node-id"
        if not isinstance(label, str) or len(label) > MAX_DIAGRAM_LABEL_LEN:
            return False, "node-label-too-long"
        node_ids.add(node_id)
    for edge in edges:
        if not isinstance(edge, dict):
            return False, "edge-not-object"
        if edge.get("from") not in node_ids or edge.get("to") not in node_ids:
            return False, "edge-references-unknown-node"
        label = edge.get("label")
        if label is not None and (not isinstance(label, str) or len(label) > MAX_DIAGRAM_LABEL_LEN):
            return False, "edge-label-too-long"
    return True, ""


def _invalid_formula_callout(block: dict[str, object]) -> dict[str, object]:
    latex = str(block.get("latex", ""))[:2000]
    return {
        "id": block.get("id", ""),
        "type": "callout",
        "origin": block.get("origin", "lecture"),
        "sourceRefs": block.get("sourceRefs", []),
        "uncertain": True,
        "editedByUser": False,
        "variant": "warning",
        "text": f"این فرمول قابل نمایش نیست و به‌جای آن متن خام آورده شده: {latex}",
    }


def _invalid_diagram_callout(block: dict[str, object]) -> dict[str, object]:
    return {
        "id": block.get("id", ""),
        "type": "callout",
        "origin": block.get("origin", "lecture"),
        "sourceRefs": block.get("sourceRefs", []),
        "uncertain": True,
        "editedByUser": False,
        "variant": "warning",
        "text": "نمودار این بخش معتبر نبود و حذف شد.",
    }


# ---------------------------------------------------------------------------
# Stage 6: coverage and faithfulness
# ---------------------------------------------------------------------------


def flatten_blocks(blocks: list[dict[str, object]]) -> list[dict[str, object]]:
    """All blocks including those nested in lists and collapsible details."""
    result: list[dict[str, object]] = []
    for block in blocks:
        result.append(block)
        for key in ("items", "content"):
            nested = block.get(key)
            if isinstance(nested, list):
                nested_blocks = [entry for entry in nested if isinstance(entry, dict)]
                result.extend(flatten_blocks(nested_blocks))
    return result


def _collect_source_refs(blocks: list[dict[str, object]]) -> list[dict[str, object]]:
    refs: list[dict[str, object]] = []
    for block in flatten_blocks(blocks):
        raw_refs = block.get("sourceRefs")
        if isinstance(raw_refs, list):
            for ref in raw_refs:
                if isinstance(ref, dict):
                    refs.append(ref)
    return refs


def compute_coverage(
    active: list[IndexedSegment],
    blocks: list[dict[str, object]],
) -> tuple[float, list[int]]:
    """Fraction of active segments referenced by at least one block."""
    if not active:
        return 1.0, []
    covered: set[int] = set()
    for ref in _collect_source_refs(blocks):
        indexes = ref.get("segmentIndexes")
        if isinstance(indexes, list):
            for value in indexes:
                if isinstance(value, int):
                    covered.add(value)
        start = _as_positive_int(ref.get("startMs"))
        end = _as_positive_int(ref.get("endMs"))
        if start is None or end is None:
            continue
        for entry in active:
            if entry.segment.end_ms > start and entry.segment.start_ms < end:
                covered.add(entry.index)
    uncovered = [entry.index for entry in active if entry.index not in covered]
    return (len(active) - len(uncovered)) / len(active), uncovered


def added_content_ratio(blocks: list[dict[str, object]]) -> float:
    flat = flatten_blocks(blocks)
    if not flat:
        return 0.0
    added = sum(1 for block in flat if block.get("origin") == "added")
    return added / len(flat)


def _apply_faithfulness(
    blocks: list[dict[str, object]],
    *,
    include_added_explanations: bool,
    max_added_ratio: float,
    warnings: list[str],
) -> list[dict[str, object]]:
    """Enforce the added-content policy instead of trusting the model.

    - Toggle off: every block marked `added` is removed.
    - Toggle on: if the added ratio exceeds the cap, the excess added blocks are
      marked uncertain (kept, but clearly flagged for review).
    """
    if not include_added_explanations:
        kept = [block for block in blocks if block.get("origin") != "added"]
        if len(kept) != len(blocks):
            warnings.append("added_blocks_removed")
        return kept

    total = len(blocks)
    if total == 0:
        return blocks
    allowed_added = int(total * max_added_ratio)
    added_seen = 0
    for block in blocks:
        if block.get("origin") != "added":
            continue
        added_seen += 1
        if added_seen > allowed_added:
            block["uncertain"] = True
    if added_seen > allowed_added:
        warnings.append("added_ratio_capped")
    return blocks


# ---------------------------------------------------------------------------
# Stage 7: document assembly
# ---------------------------------------------------------------------------


def build_note_document(
    lecture_title: str,
    blocks: list[dict[str, object]],
    *,
    model: str,
    gateway: str,
    prompt_template_version: str,
    token_usage: dict[str, int],
    estimated_cost_usd: float,
    timings_ms: dict[str, float],
) -> NoteDocument:
    payload: dict[str, object] = {
        "version": 1,
        "blocks": blocks,
        "metadata": {
            "title": lecture_title,
            "model": model,
            "gateway": gateway,
            "promptTemplateVersion": prompt_template_version,
            "tokenUsage": token_usage,
            "estimatedCostUsd": estimated_cost_usd,
            "timingsMs": timings_ms,
            "createdAt": datetime.now(UTC).isoformat(),
        },
    }
    return NoteDocument.model_validate(payload)


def _parse_json(content: str) -> object:
    try:
        return json.loads(content)
    except (json.JSONDecodeError, TypeError) as exc:
        raise NoteGenerationError("llm_output_not_json") from exc


def _outline_topic_draft(entry: object) -> tuple[str, int, int, str] | None:
    if not isinstance(entry, dict):
        return None
    title = entry.get("title")
    start = _as_int(entry.get("startSegmentIndex"))
    end = _as_int(entry.get("endSegmentIndex"))
    summary = entry.get("summary", "")
    if not isinstance(title, str) or not title.strip() or start is None or end is None:
        return None
    return title.strip()[:200], start, end, summary if isinstance(summary, str) else ""


def parse_topics(payload: object, active_count: int) -> list[Topic]:
    """Validate model topics and make them cover every active segment once.

    Out-of-range, overlapping, or gapped ranges are repaired deterministically:
    sort by start, clamp, and make the sequence contiguous from 0 to
    active_count - 1. If nothing usable remains, fall back to one topic.
    """
    if active_count <= 0:
        return []
    raw_topics: object = payload.get("topics") if isinstance(payload, dict) else None
    drafts: list[tuple[str, int, int, str]] = []
    if isinstance(raw_topics, list):
        for entry in raw_topics:
            parsed = _outline_topic_draft(entry)
            if parsed is not None:
                drafts.append(parsed)

    drafts.sort(key=lambda item: (item[1], item[2]))
    if not drafts:
        return [Topic(title="جزوهٔ جلسه", summary="", start=0, end=active_count - 1)]

    topics: list[Topic] = []
    cursor = 0
    for title, _start, end, summary in drafts:
        if cursor > active_count - 1:
            break
        end = max(cursor, min(end, active_count - 1))
        topics.append(
            Topic(
                title=title,
                summary=summary[:500],
                start=cursor,
                end=end,
            )
        )
        cursor = end + 1
    if not topics:
        return [Topic(title="جزوهٔ جلسه", summary="", start=0, end=active_count - 1)]

    # Make sure the last topic reaches the last active segment.
    last = topics[-1]
    if last.end < active_count - 1:
        topics[-1] = Topic(
            title=last.title, summary=last.summary, start=last.start, end=active_count - 1
        )
    return topics


def _section_range(active_slice: list[IndexedSegment], transcript_id: str) -> _SectionRange:
    return _SectionRange(
        transcript_id=transcript_id,
        start_ms=min(entry.segment.start_ms for entry in active_slice),
        end_ms=max(entry.segment.end_ms for entry in active_slice),
        segments=active_slice,
    )


def _normalize_and_validate_blocks(
    raw_blocks: object,
    *,
    section: _SectionRange,
    counter: _IdCounter,
    warnings: list[str],
) -> list[dict[str, object]]:
    """Normalize drafts, apply math/diagram validation, validate each block."""
    if not isinstance(raw_blocks, list):
        raise NoteGenerationError("llm_output_not_array")

    candidates: list[dict[str, object]] = []
    dropped = 0
    for draft in raw_blocks:
        normalized = _normalize_block(draft, section=section, counter=counter)
        if normalized is None:
            dropped += 1
        else:
            candidates.append(normalized)

    validated: list[dict[str, object]] = []
    for candidate in candidates:
        block_type = candidate.get("type")
        if block_type == "displayFormula":
            latex = candidate.get("latex")
            if not isinstance(latex, str) or not is_valid_latex(latex):
                warnings.append("invalid_formula")
                candidate = _invalid_formula_callout(candidate)
        elif block_type == "diagram":
            ok, _reason = validate_diagram(
                {
                    "nodes": candidate.get("nodes", []),
                    "edges": candidate.get("edges", []),
                }
            )
            if not ok:
                warnings.append("invalid_diagram")
                candidate = _invalid_diagram_callout(candidate)
        try:
            _BLOCK_ADAPTER.validate_python(candidate)
        except ValidationError:
            dropped += 1
        else:
            validated.append(candidate)

    if dropped:
        warnings.append("invalid_blocks_dropped")
    return validated


# ---------------------------------------------------------------------------
# Section generation (shared by the full pipeline and section regeneration)
# ---------------------------------------------------------------------------


async def _generate_section_blocks(
    *,
    provider: LlmProvider,
    budget: TokenBudget,
    topic_title: str,
    topic_summary: str,
    active_slice: list[IndexedSegment],
    transcript_id: str,
    glossary: list[tuple[str, list[str]]],
    detail_level: str,
    include_added_explanations: bool,
    counter: _IdCounter,
) -> tuple[list[dict[str, object]], list[str], int, int]:
    """Run one section call and return (blocks, warnings, fresh, cached)."""
    section = _section_range(active_slice, transcript_id)
    segments_text = format_segments(
        [
            (entry.index, entry.segment.start_ms, entry.segment.end_ms, entry.segment.text)
            for entry in active_slice
        ]
    )
    user_prompt = build_section_prompt(
        topic_title=topic_title,
        topic_summary=topic_summary,
        segments_text=segments_text,
        section_start_ms=section.start_ms,
        section_end_ms=section.end_ms,
        detail_level=detail_level,
        include_added_explanations=include_added_explanations,
        glossary=glossary,
    )
    budget.check()
    result = await provider.generate_structured(
        system_prompt=SECTION_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=SECTION_SCHEMA,
        temperature=0.3,
    )
    if not result.cached:
        budget.charge(result.input_tokens, result.output_tokens)

    raw = _parse_json(result.content)
    warnings: list[str] = []
    blocks = _normalize_and_validate_blocks(
        raw, section=section, counter=counter, warnings=warnings
    )
    blocks = _apply_faithfulness(
        blocks,
        include_added_explanations=include_added_explanations,
        max_added_ratio=0.4,
        warnings=warnings,
    )
    fresh = 0 if result.cached else 1
    cached = 1 if result.cached else 0
    return blocks, warnings, fresh, cached


async def run_section_generation(
    *,
    transcript_id: str,
    topic_title: str,
    topic_summary: str,
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
    detail_level: str = "standard",
    include_added_explanations: bool = True,
    llm: LlmProvider | None = None,
    cache: LlmCallCache | None = None,
    budget_limit: int | None = None,
    start_block_index: int = 0,
) -> SectionResult:
    """Regenerate one section from a transcript slice.

    `start_block_index` lets the caller keep generated ids disjoint from the
    blocks already in the document; the caller may also reassign ids. Ids are
    suffixed with a short hash of the section title to stay stable across
    unrelated sections.
    """
    settings = get_settings()
    base_llm = llm or get_llm_provider()
    effective_cache: LlmCallCache = (
        cache
        if cache is not None
        else (DiskLlmCache(settings.llm_cache_dir) if settings.llm_cache_dir else MemoryLlmCache())
    )
    provider = CachingLlmProvider(base_llm, effective_cache)
    limit = budget_limit if budget_limit is not None else settings.llm_token_budget_per_lecture
    budget = TokenBudget(limit)
    active = [
        IndexedSegment(
            index=seg.original_index if seg.original_index is not None else i,
            segment=seg,
        )
        for i, seg in enumerate(segments)
    ]
    if not active:
        raise NoteGenerationError("empty_transcript")
    counter = _IdCounter()
    for _ in range(start_block_index):
        counter.next()
    blocks, warnings, fresh, cached = await _generate_section_blocks(
        provider=provider,
        budget=budget,
        topic_title=topic_title,
        topic_summary=topic_summary,
        active_slice=active,
        transcript_id=transcript_id,
        glossary=glossary or [],
        detail_level=detail_level,
        include_added_explanations=include_added_explanations,
        counter=counter,
    )
    # Disambiguate ids so regenerated blocks never collide with preserved ones.
    suffix = hashlib.sha256(f"{topic_title}:{int(time.time() * 1000)}".encode()).hexdigest()[:6]
    for block in blocks:
        block_id = block.get("id")
        if isinstance(block_id, str):
            block["id"] = f"{block_id}-{suffix}"
    return SectionResult(
        blocks=blocks,
        token_usage={"input": budget.input_tokens, "output": budget.output_tokens},
        estimated_cost_usd=0.0,
        warnings=sorted(set(warnings)),
        fresh_calls=fresh,
        cached_calls=cached,
    )


# ---------------------------------------------------------------------------
# Full pipeline
# ---------------------------------------------------------------------------


async def run_generation_pipeline(
    *,
    lecture_title: str,
    transcript_id: str,
    segments: list[Segment],
    glossary: list[tuple[str, list[str]]] | None = None,
    detail_level: str = "standard",
    include_added_explanations: bool = True,
    llm: LlmProvider | None = None,
    cache: LlmCallCache | None = None,
    budget_limit: int | None = None,
) -> PipelineResult:
    """Run the full note generation pipeline.

    Raises `NoteGenerationError` for malformed/unusable model output,
    `BudgetExceededError` when the token budget is exhausted, and
    `LlmProviderError` for provider/transport failures.
    """
    settings = get_settings()
    base_llm = llm or get_llm_provider()
    effective_cache: LlmCallCache = (
        cache
        if cache is not None
        else (DiskLlmCache(settings.llm_cache_dir) if settings.llm_cache_dir else MemoryLlmCache())
    )
    provider = CachingLlmProvider(base_llm, effective_cache)
    limit = budget_limit if budget_limit is not None else settings.llm_token_budget_per_lecture
    budget = TokenBudget(limit)
    warnings: list[str] = []
    fresh_calls = 0
    cached_calls = 0
    estimated_cost = 0.0
    started = time.perf_counter()
    timings: dict[str, float] = {}

    # ---- Stage 1: Preprocess ----
    stage_started = time.perf_counter()
    active, skipped = preprocess(segments)
    timings["preprocess"] = _elapsed_ms(stage_started)
    if not active:
        raise NoteGenerationError("empty_transcript")
    if skipped:
        warnings.append("chitchat_skipped")

    # ---- Stage 2: Outline ----
    stage_started = time.perf_counter()
    segments_text = format_segments(
        [
            (entry.index, entry.segment.start_ms, entry.segment.end_ms, entry.segment.text)
            for entry in active
        ]
    )
    budget.check()
    outline_result = await provider.generate_structured(
        system_prompt=OUTLINE_SYSTEM_PROMPT,
        user_prompt=build_outline_prompt(segments_text, len(active), detail_level=detail_level),
        schema=OUTLINE_SCHEMA,
        temperature=0.2,
    )
    if outline_result.cached:
        cached_calls += 1
    else:
        fresh_calls += 1
        budget.charge(outline_result.input_tokens, outline_result.output_tokens)
        estimated_cost += outline_result.cost_usd
    outline_payload = _parse_json(outline_result.content)
    topics = parse_topics(outline_payload, len(active))
    timings["outline"] = _elapsed_ms(stage_started)

    # ---- Stage 3-6: Sections ----
    stage_started = time.perf_counter()
    counter = _IdCounter()
    final_blocks: list[dict[str, object]] = []
    for topic in topics:
        topic_slice = active[topic.start : topic.end + 1]
        if not topic_slice:
            continue
        blocks, section_warnings, fresh, cached = await _generate_section_blocks(
            provider=provider,
            budget=budget,
            topic_title=topic.title,
            topic_summary=topic.summary,
            active_slice=topic_slice,
            transcript_id=transcript_id,
            glossary=glossary or [],
            detail_level=detail_level,
            include_added_explanations=include_added_explanations,
            counter=counter,
        )
        warnings.extend(section_warnings)
        fresh_calls += fresh
        cached_calls += cached
        final_blocks.extend(blocks)
    timings["section"] = _elapsed_ms(stage_started)

    if not final_blocks:
        raise NoteGenerationError("no_blocks")

    # ---- Coverage & faithfulness summary ----
    coverage_ratio, uncovered = compute_coverage(active, final_blocks)
    if uncovered:
        warnings.append("coverage_gap")
    added_ratio = added_content_ratio(final_blocks)

    timings["total"] = _elapsed_ms(started)
    model = f"{base_llm.provider_name}/{base_llm.model}"
    gateway = settings.llm_base_url or base_llm.provider_name
    token_usage = {"input": budget.input_tokens, "output": budget.output_tokens}

    note_doc = build_note_document(
        lecture_title,
        final_blocks,
        model=model,
        gateway=gateway,
        prompt_template_version=PROMPT_TEMPLATE_VERSION,
        token_usage=token_usage,
        estimated_cost_usd=round(estimated_cost, 6),
        timings_ms=timings,
    )

    return PipelineResult(
        note_document=note_doc,
        token_usage=token_usage,
        estimated_cost_usd=round(estimated_cost, 6),
        timings_ms=timings,
        model=model,
        gateway=gateway,
        prompt_template_version=PROMPT_TEMPLATE_VERSION,
        warnings=sorted(set(warnings)),
        coverage_ratio=coverage_ratio,
        added_ratio=added_ratio,
        fresh_calls=fresh_calls,
        cached_calls=cached_calls,
    )


def _elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000.0, 2)
