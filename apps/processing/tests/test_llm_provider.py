"""Tests for the LLM provider hardening.

The OpenAI-compatible provider is tested with a Fake URL opener: no network is
touched. These tests prove retry/backoff behaviour, Retry-After handling,
gateway failover, circuit breaking, token/cost accounting, and the production
guard on the fixture provider.
"""

from __future__ import annotations

import email.message
import io
import json
import urllib.error
from typing import Any

import pytest

from classor_processing.providers import llm
from classor_processing.providers.llm import (
    CircuitBreaker,
    LlmProviderError,
    OpenAiCompatibleProvider,
    get_llm_provider,
)

pytestmark = pytest.mark.anyio


class FakeHttpResponse:
    """Minimal urlopen response stub (read-only)."""

    def __init__(self, payload: dict[str, Any]) -> None:
        self._body = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._body


def _http_error(url: str, code: int, retry_after: str | None = None) -> urllib.error.HTTPError:
    headers = email.message.Message()
    if retry_after is not None:
        headers["Retry-After"] = retry_after
    return urllib.error.HTTPError(url, code, f"HTTP {code}", headers, io.BytesIO(b"error body"))


def _success_payload(
    content: str = '{"ok": true}', *, prompt: int = 100, completion: int = 50
) -> dict[str, Any]:
    return {
        "choices": [{"message": {"content": content}}],
        "usage": {"prompt_tokens": prompt, "completion_tokens": completion},
    }


def _provider(
    *,
    base_url: str = "http://primary.test",
    gateways: list[str] | None = None,
    price_table: dict[str, tuple[float, float]] | None = None,
) -> OpenAiCompatibleProvider:
    return OpenAiCompatibleProvider(
        base_url=base_url,
        api_key="test-key",
        model="m",
        gateways=gateways,
        price_table=price_table,
    )


async def test_success_captures_tokens_cost_and_sends_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: list[llm.urllib.request.Request] = []

    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        captured.append(req)
        return FakeHttpResponse(_success_payload())

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    provider = _provider(price_table={"m": (0.001, 0.002)})
    schema: dict[str, object] = {"type": "object", "required": ["ok"]}
    result = await provider.generate_structured("system", "user", schema=schema, temperature=0.25)
    assert result.content == '{"ok": true}'
    assert (result.input_tokens, result.output_tokens) == (100, 50)
    assert result.cost_usd == pytest.approx(0.0002)
    assert result.provider == "openai-compatible"
    assert result.model == "m"
    assert result.cached is False

    body = json.loads(captured[0].data.decode("utf-8"))
    assert body["model"] == "m"
    assert body["temperature"] == 0.25
    assert body["response_format"]["type"] == "json_schema"
    assert body["response_format"]["json_schema"]["schema"] == schema
    assert captured[0].headers["Authorization"] == "Bearer test-key"


async def test_429_honours_retry_after_then_succeeds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    calls = {"count": 0}

    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        calls["count"] += 1
        if calls["count"] == 1:
            raise _http_error(req.full_url, 429, retry_after="7")
        return FakeHttpResponse(_success_payload())

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    monkeypatch.setattr(llm.asyncio, "sleep", fake_sleep)

    result = await _provider().generate_structured("s", "u", schema=None)
    assert result.content.startswith('{"ok"')
    assert calls["count"] == 2
    assert sleeps == [7.0]


async def test_5xx_exhausts_retries_and_does_not_sleep_after_last_attempt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        raise _http_error(req.full_url, 503)

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    monkeypatch.setattr(llm.asyncio, "sleep", fake_sleep)

    with pytest.raises(LlmProviderError) as exc:
        await _provider().generate_structured("s", "u", schema=None)
    assert exc.value.status_code == 503
    assert len(sleeps) == 5


async def test_non_retryable_error_fails_immediately(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = {"count": 0}

    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        calls["count"] += 1
        raise _http_error(req.full_url, 400)

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    with pytest.raises(LlmProviderError) as exc:
        await _provider().generate_structured("s", "u", schema=None)
    assert exc.value.status_code == 400
    assert calls["count"] == 1


async def test_gateway_failover_and_circuit_breaker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    attempts_by_url: dict[str, int] = {}

    async def fake_sleep(seconds: float) -> None:
        del seconds

    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        attempts_by_url[req.full_url] = attempts_by_url.get(req.full_url, 0) + 1
        if req.full_url.startswith("http://secondary.test"):
            raise _http_error(req.full_url, 503)
        return FakeHttpResponse(_success_payload())

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    monkeypatch.setattr(llm.asyncio, "sleep", fake_sleep)

    provider = _provider(
        base_url="http://primary.test",
        gateways=["http://secondary.test"],
    )
    # Secondary is tried first, fails 6 times, then the primary succeeds.
    for _ in range(3):
        result = await provider.generate_structured("s", "u", schema=None)
        assert result.content.startswith('{"ok"')

    secondary_url = "http://secondary.test/chat/completions"
    primary_url = "http://primary.test/chat/completions"
    assert attempts_by_url[secondary_url] == 18
    assert attempts_by_url[primary_url] == 3

    # Three failures opened the secondary's circuit breaker: the 4th call goes
    # straight to the primary.
    await provider.generate_structured("s", "u", schema=None)
    assert attempts_by_url[secondary_url] == 18
    assert attempts_by_url[primary_url] == 4


async def test_malformed_gateway_payload_is_a_provider_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        return FakeHttpResponse({"unexpected": True})

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    with pytest.raises(LlmProviderError) as exc:
        await _provider().generate_structured("s", "u", schema=None)
    assert exc.value.status_code is None


async def test_error_object_payload_is_a_provider_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_urlopen(req: llm.urllib.request.Request) -> FakeHttpResponse:
        return FakeHttpResponse({"error": {"code": 429, "message": "slow down"}})

    monkeypatch.setattr(llm, "_urlopen_request", fake_urlopen)
    with pytest.raises(LlmProviderError) as exc:
        await _provider().generate_structured("s", "u", schema=None)
    assert exc.value.status_code == 429


def test_circuit_breaker_half_open_then_recovers(monkeypatch: pytest.MonkeyPatch) -> None:
    breaker = CircuitBreaker(failure_threshold=2, cooldown_seconds=10.0)
    assert breaker.allow()
    breaker.record_failure()
    assert breaker.allow()
    breaker.record_failure()
    assert not breaker.allow()

    # Simulate cooldown elapsed.
    now = llm.time.monotonic()
    monkeypatch.setattr(llm.time, "monotonic", lambda: now + 11.0)
    assert breaker.allow()  # half-open trial
    breaker.record_success()
    assert breaker.allow()


def test_backoff_is_bounded_and_increasing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(llm.random, "uniform", lambda _a, _b: 0.0)
    provider = _provider()
    assert provider._backoff(0) == 1.0
    assert provider._backoff(2) == 4.0
    assert provider._backoff(10) == 30.0


def test_fixture_provider_refuses_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCESSING_LLM_PROVIDER", "fixture")
    monkeypatch.setenv("PROCESSING_STT_PROVIDER", "fixture")
    monkeypatch.setenv("PROCESSING_ENVIRONMENT", "production")
    with pytest.raises(ValueError, match="Fixture"):
        get_llm_provider()


def test_token_count_rejects_malformed_usage() -> None:
    assert llm._token_count(42, 10) == 42
    assert llm._token_count("not-a-number", 10) == 10
    assert llm._token_count(-5, 10) == 10
    assert llm._token_count(True, 10) == 10
