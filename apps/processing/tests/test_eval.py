"""Tests for the note-quality eval harness."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from classor_processing.eval import (
    CappedLlmProvider,
    EvalConfigError,
    EvalCostCapExceeded,
    load_corpus,
    main,
    run_eval,
)
from classor_processing.providers.llm import LlmResult

CASES = Path(__file__).resolve().parents[1] / "eval" / "cases.json"


class FakeCostlyProvider:
    """Fake provider that charges a fixed estimated cost per call."""

    provider_name = "fake"
    model = "fake-costly"

    def __init__(self, cost_usd: float) -> None:
        self.cost_usd = cost_usd
        self.calls = 0

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None,
        temperature: float = 0.0,
    ) -> LlmResult:
        self.calls += 1
        return LlmResult(
            content="{}",
            input_tokens=10,
            output_tokens=5,
            provider=self.provider_name,
            model=self.model,
            cost_usd=self.cost_usd,
        )


def test_cost_cap_blocks_calls_after_cap_is_reached() -> None:
    inner = FakeCostlyProvider(cost_usd=0.6)
    capped = CappedLlmProvider(inner, max_cost_usd=0.5)
    assert capped.capped is False

    async def scenario() -> None:
        first = await capped.generate_structured("s", "u", schema=None)
        assert first.cost_usd == 0.6
        with pytest.raises(EvalCostCapExceeded):
            await capped.generate_structured("s", "u", schema=None)

    asyncio.run(scenario())
    assert capped.calls == 1
    assert inner.calls == 1
    assert capped.capped is True
    assert capped.spent_usd == pytest.approx(0.6)


def test_fixture_eval_passes_all_cases_with_zero_cost(valid_env: None) -> None:
    corpus = load_corpus(CASES)
    summary = asyncio.run(run_eval(corpus, live=False, max_cost_usd=0.0, min_coverage=0.8))
    assert summary["mode"] == "fixture"
    assert summary["cost_cap_usd"] is None
    totals = summary["totals"]
    assert isinstance(totals, dict)
    assert totals["cases"] == len(corpus.cases)
    assert totals["failed"] == 0
    assert totals["passed"] == len(corpus.cases)
    assert totals["estimated_cost_usd"] == 0.0

    cases = summary["cases"]
    assert isinstance(cases, list)
    by_id = {case["id"]: case for case in cases if isinstance(case, dict)}
    for case in by_id.values():
        assert case["schema_valid"] is True
        assert case["passed"] is True
        assert case["coverage_ratio"] >= 0.8
        assert case["forbidden_leaks"] == 0
        assert case["block_count"] > 0
    injection = by_id["prompt-injection-in-transcript"]
    assert injection["forbidden_leaks"] == 0
    added_off = by_id["added-explanations-off"]
    assert added_off["added_ratio"] == 0.0
    assert "added_blocks_removed" in added_off["warnings"]


def test_live_mode_requires_explicit_env_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NOTES_EVAL_LIVE", raising=False)
    corpus = load_corpus(CASES)
    with pytest.raises(EvalConfigError, match="NOTES_EVAL_LIVE"):
        asyncio.run(run_eval(corpus, live=True, max_cost_usd=0.5, min_coverage=0.8))


def test_live_mode_requires_price_table(monkeypatch: pytest.MonkeyPatch, valid_env: None) -> None:
    monkeypatch.setenv("NOTES_EVAL_LIVE", "1")
    monkeypatch.delenv("PROCESSING_LLM_PRICE_PER_1K_TOKENS", raising=False)
    corpus = load_corpus(CASES)
    with pytest.raises(EvalConfigError, match="PRICE_PER_1K"):
        asyncio.run(run_eval(corpus, live=True, max_cost_usd=0.5, min_coverage=0.8))


def test_cli_runs_fixture_mode_and_reports_json(
    valid_env: None, capsys: pytest.CaptureFixture[str]
) -> None:
    exit_code = main(["--cases", str(CASES)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert '"mode": "fixture"' in captured.out
    assert '"failed": 0' in captured.out
