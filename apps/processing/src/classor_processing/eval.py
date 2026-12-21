"""Note-quality evaluation harness (zero spend by default).

Runs every case in ``apps/processing/eval/cases.json`` through the real note
generation pipeline and reports machine-readable metrics: schema validity,
coverage, added-content ratio, uncertainty, warnings, latency and cost.

Default mode uses the deterministic ``FixtureLlmProvider`` only, so it never
touches the network and never spends money. Live mode is opt-in and doubly
guarded:

* ``--live`` requires ``NOTES_EVAL_LIVE=1`` in the environment.
* A price table must be configured (``PROCESSING_LLM_PRICE_PER_1K_TOKENS``) and
  a positive ``--max-cost-usd`` cap is enforced between provider calls. An
  in-flight call can overshoot the cap by at most one call's estimated cost.

The rubric the metrics map to lives in ``docs/note-quality-rubric.md``.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Literal, cast

from pydantic import BaseModel, ConfigDict, Field

from classor_processing.pipeline.budget import BudgetExceededError
from classor_processing.pipeline.generate import (
    NoteGenerationError,
    flatten_blocks,
    run_generation_pipeline,
)
from classor_processing.pipeline.llm_cache import MemoryLlmCache
from classor_processing.pipeline.prompts import PROMPT_TEMPLATE_VERSION
from classor_processing.providers.llm import (
    FixtureLlmProvider,
    LlmProvider,
    LlmProviderError,
    LlmResult,
    get_llm_provider,
)
from classor_processing.providers.stt import Segment
from classor_processing.schemas.note import NoteDocument

DEFAULT_CASES_PATH = Path(__file__).resolve().parents[2] / "eval" / "cases.json"


class EvalConfigError(Exception):
    """Misconfigured harness invocation; no provider call was made."""


class EvalCostCapExceeded(Exception):
    """The estimated USD cap was reached; further calls were refused."""


class EvalSegment(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    start_ms: int = Field(alias="startMs", ge=0)
    end_ms: int = Field(alias="endMs", ge=0)
    text: str = Field(min_length=1)


class EvalCase(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1)
    lecture_title: str = Field(alias="lectureTitle", min_length=1)
    detail_level: Literal["brief", "standard", "detailed"] = Field(
        default="standard", alias="detailLevel"
    )
    include_added_explanations: bool = Field(default=True, alias="includeAddedExplanations")
    segments: list[EvalSegment] = Field(min_length=1)
    forbidden_added_substrings: list[str] = Field(
        default_factory=list, alias="forbiddenAddedSubstrings"
    )


class EvalCorpus(BaseModel):
    cases: list[EvalCase] = Field(min_length=1)


class CaseReport(BaseModel):
    id: str
    passed: bool
    schema_valid: bool
    block_count: int = 0
    block_types: dict[str, int] = Field(default_factory=dict)
    uncertain_blocks: int = 0
    coverage_ratio: float = 0.0
    added_ratio: float = 0.0
    warnings: list[str] = Field(default_factory=list)
    forbidden_leaks: int = 0
    token_usage: dict[str, int] = Field(default_factory=dict)
    estimated_cost_usd: float = 0.0
    fresh_calls: int = 0
    cached_calls: int = 0
    latency_ms: float = 0.0
    error: str | None = None


class CappedLlmProvider:
    """Delegate to a provider but refuse new calls once the USD cap is hit.

    Costs are the provider's own estimates (token counts × configured price
    table). The check happens before a call, so one in-flight call may end
    above the cap; that overshoot is bounded by a single call.
    """

    def __init__(self, inner: LlmProvider, *, max_cost_usd: float) -> None:
        self._inner = inner
        self._max_cost_usd = max_cost_usd
        self.provider_name = inner.provider_name
        self.model = inner.model
        self.spent_usd = 0.0
        self.calls = 0

    @property
    def capped(self) -> bool:
        return self.spent_usd >= self._max_cost_usd

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None,
        temperature: float = 0.0,
    ) -> LlmResult:
        if self.capped:
            raise EvalCostCapExceeded
        result = await self._inner.generate_structured(
            system_prompt,
            user_prompt,
            schema=schema,
            temperature=temperature,
        )
        self.spent_usd += result.cost_usd
        self.calls += 1
        return result


def load_corpus(path: Path) -> EvalCorpus:
    raw: object = json.loads(path.read_text(encoding="utf-8"))
    return EvalCorpus.model_validate(raw)


def _iter_strings(value: object) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _iter_strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _iter_strings(item)


def _count_forbidden_leaks(blocks: list[dict[str, object]], forbidden: list[str]) -> int:
    needles = [needle.casefold() for needle in forbidden if needle]
    if not needles:
        return 0
    leaks = 0
    for block in blocks:
        if block.get("origin") != "added":
            continue
        text = " ".join(_iter_strings(block)).casefold()
        if any(needle in text for needle in needles):
            leaks += 1
    return leaks


def _build_report(case: EvalCase, result_document: NoteDocument) -> CaseReport:
    payload = result_document.model_dump(by_alias=True)
    blocks = flatten_blocks(cast(list[dict[str, object]], payload["blocks"]))
    block_types: dict[str, int] = {}
    for block in blocks:
        kind = block.get("type")
        if isinstance(kind, str):
            block_types[kind] = block_types.get(kind, 0) + 1
    uncertain = sum(1 for block in blocks if block.get("uncertain") is True)
    schema_valid = True
    try:
        NoteDocument.model_validate(payload)
    except ValueError:
        schema_valid = False
    return CaseReport(
        id=case.id,
        passed=schema_valid,
        schema_valid=schema_valid,
        block_count=len(blocks),
        block_types=dict(sorted(block_types.items())),
        uncertain_blocks=uncertain,
        forbidden_leaks=_count_forbidden_leaks(blocks, case.forbidden_added_substrings),
    )


async def _evaluate_case(
    case: EvalCase, provider: LlmProvider, *, min_coverage: float
) -> CaseReport:
    segments = [
        Segment(start_ms=item.start_ms, end_ms=item.end_ms, text=item.text)
        for item in case.segments
    ]
    started = time.perf_counter()
    try:
        result = await run_generation_pipeline(
            lecture_title=case.lecture_title,
            transcript_id=f"eval-{case.id}",
            segments=segments,
            detail_level=case.detail_level,
            include_added_explanations=case.include_added_explanations,
            llm=provider,
            cache=MemoryLlmCache(),
        )
    except NoteGenerationError as exc:
        return CaseReport(
            id=case.id,
            passed=False,
            schema_valid=False,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            error=f"generation_failed:{exc}",
        )
    except BudgetExceededError as exc:
        return CaseReport(
            id=case.id,
            passed=False,
            schema_valid=False,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            error=f"budget_exceeded:{exc.code}",
        )
    except LlmProviderError as exc:
        return CaseReport(
            id=case.id,
            passed=False,
            schema_valid=False,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            error=f"llm_error:{exc.status_code if exc.status_code is not None else 'local'}",
        )
    except EvalCostCapExceeded:
        return CaseReport(
            id=case.id,
            passed=False,
            schema_valid=False,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            error="cost_cap_exceeded",
        )
    except TimeoutError:
        return CaseReport(
            id=case.id,
            passed=False,
            schema_valid=False,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            error="timeout",
        )
    latency_ms = round((time.perf_counter() - started) * 1000, 2)

    report = _build_report(case, result.note_document)
    payload = result.note_document.model_dump(by_alias=True)
    blocks = flatten_blocks(cast(list[dict[str, object]], payload["blocks"]))
    added_blocks = sum(1 for block in blocks if block.get("origin") == "added")
    added_policy_ok = case.include_added_explanations or added_blocks == 0
    return report.model_copy(
        update={
            "coverage_ratio": round(result.coverage_ratio, 4),
            "added_ratio": round(result.added_ratio, 4),
            "warnings": result.warnings,
            "token_usage": result.token_usage,
            "estimated_cost_usd": result.estimated_cost_usd,
            "fresh_calls": result.fresh_calls,
            "cached_calls": result.cached_calls,
            "latency_ms": latency_ms,
            "passed": (
                report.schema_valid
                and result.coverage_ratio >= min_coverage
                and report.forbidden_leaks == 0
                and added_policy_ok
            ),
        }
    )


def _select_provider(
    live: bool, max_cost_usd: float
) -> tuple[LlmProvider, CappedLlmProvider | None]:
    if not live:
        # Explicitly fixture-only: even if a hosted provider is configured in
        # the environment, the default eval run cannot spend money.
        return FixtureLlmProvider(), None
    if os.environ.get("NOTES_EVAL_LIVE") != "1":
        raise EvalConfigError("live eval is disabled; set NOTES_EVAL_LIVE=1 to enable it")
    if max_cost_usd <= 0:
        raise EvalConfigError("--max-cost-usd must be positive in live mode")
    if not os.environ.get("PROCESSING_LLM_PRICE_PER_1K_TOKENS", "").strip():
        raise EvalConfigError(
            "PROCESSING_LLM_PRICE_PER_1K_TOKENS must be configured so the cost cap is measurable"
        )
    base = get_llm_provider()
    if base.provider_name == "fixture":
        raise EvalConfigError("live mode requires a hosted LLM provider, not the fixture")
    capped = CappedLlmProvider(base, max_cost_usd=max_cost_usd)
    return capped, capped


async def run_eval(
    corpus: EvalCorpus,
    *,
    live: bool,
    max_cost_usd: float,
    min_coverage: float,
) -> dict[str, object]:
    provider, capped = _select_provider(live, max_cost_usd)
    reports: list[CaseReport] = []
    for case in corpus.cases:
        reports.append(await _evaluate_case(case, provider, min_coverage=min_coverage))

    total_input = sum(report.token_usage.get("input", 0) for report in reports)
    total_output = sum(report.token_usage.get("output", 0) for report in reports)
    estimated_cost = sum(report.estimated_cost_usd for report in reports)
    passed = sum(1 for report in reports if report.passed)
    return {
        "mode": "live" if live else "fixture",
        "prompt_template_version": PROMPT_TEMPLATE_VERSION,
        "min_coverage": min_coverage,
        "cost_cap_usd": max_cost_usd if live else None,
        "provider_calls": capped.calls
        if capped is not None
        else sum(report.fresh_calls for report in reports),
        "cost_cap_reached": capped.capped if capped is not None else False,
        "totals": {
            "cases": len(reports),
            "passed": passed,
            "failed": len(reports) - passed,
            "token_usage": {"input": total_input, "output": total_output},
            "estimated_cost_usd": round(estimated_cost, 6),
        },
        "cases": [report.model_dump() for report in reports],
    }


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate note generation on the case corpus (fixture-only unless --live)."
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=DEFAULT_CASES_PATH,
        help="Path to the eval cases JSON file.",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help=(
            "Opt in to a hosted provider. Requires NOTES_EVAL_LIVE=1, a price table and a cost cap."
        ),
    )
    parser.add_argument(
        "--max-cost-usd",
        type=float,
        default=0.5,
        help="Hard USD cap enforced between provider calls in live mode.",
    )
    parser.add_argument(
        "--min-coverage",
        type=float,
        default=0.8,
        help="Minimum transcript coverage ratio for a case to pass.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    try:
        corpus = load_corpus(args.cases)
    except (OSError, ValueError) as exc:
        print(f"Could not load eval cases: {exc}", file=sys.stderr)
        return 2
    try:
        summary = asyncio.run(
            run_eval(
                corpus,
                live=bool(args.live),
                max_cost_usd=float(args.max_cost_usd),
                min_coverage=float(args.min_coverage),
            )
        )
    except EvalConfigError as exc:
        print(f"Eval configuration error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    totals = cast(dict[str, object], summary["totals"])
    return 0 if totals["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
