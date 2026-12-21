"""LLM provider interface and implementations.

All LLM access goes through this module. The web app never calls an AI
provider directly; the processing service owns the LLM boundary.

Providers:
  * fixture        - deterministic canned responses for CI / development.
                     Simulates failure modes so every repair path is tested.
                     Impossible to enable in production.
  * openai-compatible - talks to any OpenAI-compatible HTTP endpoint
                        (configurable base URL and key). Ordered failover
                        across gateways with a per-gateway circuit breaker,
                        retries with backoff + jitter on 429/5xx (honouring
                        Retry-After), token usage capture and cost estimation.
                        Disabled by default; clearly marked untested unless a
                        real endpoint is provided.

Contract: generate_structured() returns a JSON string that the caller
validates against the supplied JSON schema (e.g. the NoteDocument schema, or
a {"lines": [...]} schema for transcript correction).
"""

from __future__ import annotations

import asyncio
import http.client
import json
import random
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Protocol, cast

from classor_processing.config import get_settings


@dataclass
class LlmResult:
    """A single LLM call result.

    `content` is a JSON string validated against the requested schema by the
    pipeline. input/output tokens and cost are recorded for metering and
    budget enforcement.
    """

    content: str
    input_tokens: int
    output_tokens: int
    provider: str
    model: str
    cost_usd: float = 0.0
    # True when the result came from the LLM call cache: no new tokens were
    # spent, so budget accounting and usage records must skip it.
    cached: bool = False


class CircuitBreaker:
    """Per-gateway circuit breaker.

    After `failure_threshold` consecutive failures the gateway is opened for
    `cooldown_seconds`; subsequent calls fail fast until the cooldown elapses,
    at which point a single trial call is allowed (half-open).
    """

    def __init__(self, failure_threshold: int = 3, cooldown_seconds: float = 30.0) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._failures = 0
        self._opened_at: float | None = None

    def allow(self) -> bool:
        if self._opened_at is None:
            return True
        if time.monotonic() - self._opened_at >= self.cooldown_seconds:
            # Half-open: allow a single trial call.
            self._opened_at = None
            return True
        return False

    def record_success(self) -> None:
        self._failures = 0
        self._opened_at = None

    def record_failure(self) -> None:
        self._failures += 1
        if self._failures >= self.failure_threshold:
            self._opened_at = time.monotonic()


class LlmProvider(Protocol):
    provider_name: str
    model: str

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None,
        temperature: float = 0.0,
    ) -> LlmResult: ...


# ---------------------------------------------------------------------------
# Fixture provider (development / CI only)
# ---------------------------------------------------------------------------

# Canned notes for the Phase 2 fixture lectures, keyed by a heuristic on the
# transcript text (English terms that appear in each fixture lecture).
_FIXTURE_NOTES: dict[str, str] = {}
# Canned per-segment lines for the correction stage, keyed the same way.
_FIXTURE_LINES: dict[str, list[str]] = {}


def _note(title: str, blocks: list[dict[str, object]]) -> str:
    return json.dumps(
        {
            "version": 1,
            "blocks": blocks,
            "metadata": {
                "title": title,
                "model": "fixture",
                "gateway": "fixture",
                "promptTemplateVersion": "notes/v1",
                "tokenUsage": {"input": 240, "output": 310},
                "estimatedCostUsd": 0.0,
                "timingsMs": {
                    "preprocess": 120,
                    "outline": 450,
                    "section": 1800,
                    "math": 90,
                    "total": 2460,
                },
                "createdAt": "2026-12-06T09:00:00Z",
            },
        },
        ensure_ascii=False,
    )


def _load_fixture_notes() -> dict[str, str]:
    global _FIXTURE_NOTES
    if _FIXTURE_NOTES:
        return _FIXTURE_NOTES

    _FIXTURE_NOTES = {
        "data-structures": _note(
            "پشته (Stack) — جزوه",
            [
                {
                    "id": "b1",
                    "type": "heading",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t1",
                            "segmentIndexes": [0],
                            "startMs": 0,
                            "endMs": 4500,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "level": 1,
                    "text": "پشته (Stack)",
                },
                {
                    "id": "b2",
                    "type": "definition",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t1",
                            "segmentIndexes": [1],
                            "startMs": 4500,
                            "endMs": 9000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "term": "push",
                    "definition": "عنصر جدید را به انتهای پشته اضافه می‌کند.",
                },
                {
                    "id": "b3",
                    "type": "definition",
                    "origin": "added",
                    "sourceRefs": [
                        {
                            "transcriptId": "t1",
                            "segmentIndexes": [1],
                            "startMs": 4500,
                            "endMs": 9000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "term": "pop",
                    "definition": "عنصر بالایی پشته را حذف و بازمی‌گرداند.",
                },
                {
                    "id": "b4",
                    "type": "callout",
                    "origin": "added",
                    "sourceRefs": [
                        {
                            "transcriptId": "t1",
                            "segmentIndexes": [6],
                            "startMs": 27000,
                            "endMs": 31500,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "variant": "warning",
                    "text": (
                        "push در پشته پر خطای overflow و pop در پشته خالی خطای underflow می‌دهد."
                    ),
                },
            ],
        ),
        "calculus": _note(
            "مشتق (Derivative) — جزوه",
            [
                {
                    "id": "b1",
                    "type": "heading",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t2",
                            "segmentIndexes": [0],
                            "startMs": 0,
                            "endMs": 4000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "level": 1,
                    "text": "مشتق (Derivative)",
                },
                {
                    "id": "b2",
                    "type": "displayFormula",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t2",
                            "segmentIndexes": [0],
                            "startMs": 0,
                            "endMs": 4000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "latex": "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h)-f(x)}{h}",
                    "derivation": [],
                },
                {
                    "id": "b3",
                    "type": "callout",
                    "origin": "added",
                    "sourceRefs": [
                        {
                            "transcriptId": "t2",
                            "segmentIndexes": [1],
                            "startMs": 4000,
                            "endMs": 8000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "variant": "exam-tip",
                    "text": (
                        "نکته امتحانی: نماد مشتق f′(x) است؛ distinguish کردن f و f′ "
                        "در امتحان ضروری است."
                    ),
                },
            ],
        ),
        "physics": _note(
            "قانون دوم نیوتن و انرژی — جزوه",
            [
                {
                    "id": "b1",
                    "type": "heading",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t3",
                            "segmentIndexes": [0],
                            "startMs": 0,
                            "endMs": 4000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "level": 1,
                    "text": "قانون دوم نیوتن و انرژی",
                },
                {
                    "id": "b2",
                    "type": "displayFormula",
                    "origin": "lecture",
                    "sourceRefs": [
                        {
                            "transcriptId": "t3",
                            "segmentIndexes": [0],
                            "startMs": 0,
                            "endMs": 4000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "latex": "F = ma",
                    "derivation": [],
                },
                {
                    "id": "b3",
                    "type": "callout",
                    "origin": "added",
                    "sourceRefs": [
                        {
                            "transcriptId": "t3",
                            "segmentIndexes": [4],
                            "startMs": 16000,
                            "endMs": 20000,
                        }
                    ],
                    "uncertain": False,
                    "editedByUser": False,
                    "variant": "remember",
                    "text": "انرژی از بین نمی‌رود، فقط تبدیل می‌شود (قانون بقای انرژی)",
                },
            ],
        ),
    }
    return _FIXTURE_NOTES


def _load_fixture_lines() -> dict[str, list[str]]:
    global _FIXTURE_LINES
    if _FIXTURE_LINES:
        return _FIXTURE_LINES
    _FIXTURE_LINES = {
        "data-structures": [
            "پشته یک ساختمان دادهٔ LIFO است.",
            "عملیات اصلی پشته push و pop هستند.",
            "پیچیدگی زمانی هر دو عملیات O(1) است.",
            "push در پشته پر خطای overflow می‌دهد.",
        ],
        "calculus": [
            "مشتق تابع f در نقطهٔ x برابر حد است.",
            "قانون توان مشتق x^n برابر n·x^(n-1) است.",
            "مشتق sin x برابر cos x است.",
        ],
        "physics": [
            "قانون دوم نیوتن: F برابر m ضربدر a.",
            "انرژی جنببی برابر یک دوم m v squared است.",
            "قانون بقای انرژی: انرژی از بین نمی‌رود.",
        ],
    }
    return _FIXTURE_LINES


def _lecture_key(prompt: str) -> str:
    """Heuristically map a transcript to one of the fixture lectures.

    For note prompts the transcript is fenced in `<transcript>` tags; inspect
    only that region so few-shot examples outside the fence never influence
    the chosen fixture.
    """
    start = prompt.find("<transcript>")
    end = prompt.find("</transcript>")
    text = prompt[start + len("<transcript>") : end] if start != -1 and end != -1 else prompt
    lower = text.lower()
    if any(term in lower for term in ("push", "pop", "stack", "lifo", "overflow", "underflow")):
        return "data-structures"
    if any(
        term in lower for term in ("derivative", "limit", "f(x)", "chain rule", "differentiate")
    ):
        return "calculus"
    if any(term in lower for term in ("newton", "force", "energy", "f = ma", "acceleration")):
        return "physics"
    return "data-structures"  # sensible default


class FixtureLlmProvider:
    """Deterministic canned LLM responses for CI and day-to-day development.

    Structured output is returned as a validated JSON string. Failure modes
    (invalid JSON, schema violation, truncated output, timeouts, 429/5xx,
    gateway failover) are simulated so every repair path is tested.

    NEVER enabled in production.
    """

    def __init__(self) -> None:
        self.provider_name = "fixture"
        self.model = "fixture"
        self._notes = _load_fixture_notes()
        self._lines = _load_fixture_lines()
        self._call_count = 0

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None = None,
        temperature: float = 0.0,
    ) -> LlmResult:
        self._call_count += 1
        key = _lecture_key(user_prompt)

        # --- Simulated failure modes -----------------------------------------
        # Trigger tokens are explicit markers (`[sim:...]`) so ordinary lecture
        # text or timestamps never trigger a failure by accident.
        marker = user_prompt.lower()
        if "[sim:timeout]" in marker:
            await asyncio.sleep(100)
            raise TimeoutError("Simulated LLM timeout")
        if "[sim:rate-limit]" in marker:
            raise LlmProviderError(429, "Simulated rate limit", retry_after=5)
        if "[sim:server-error]" in marker:
            raise LlmProviderError(500, "Simulated server error")
        if "[sim:invalid-json]" in marker:
            return LlmResult(
                content="{not valid json",
                input_tokens=10,
                output_tokens=5,
                provider=self.provider_name,
                model="fixture",
            )
        if "[sim:truncated]" in marker:
            return LlmResult(
                content='{"version": 1, "blocks": [{"id": "b1", "type": "heading"',
                input_tokens=10,
                output_tokens=12,
                provider=self.provider_name,
                model="fixture",
            )

        # The pipeline asks for three different structured shapes. Detect the
        # requested shape from the schema so the fixture stays deterministic
        # for every stage.
        required = schema.get("required", []) if schema else []
        if schema and isinstance(required, list) and "lines" in required:
            content = json.dumps({"lines": self._lines.get(key, self._lines["data-structures"])})
        elif schema and isinstance(required, list) and "topics" in required:
            content = json.dumps(_fixture_outline(user_prompt, key), ensure_ascii=False)
        elif schema and schema.get("type") == "array":
            content = json.dumps(_fixture_section_blocks(user_prompt, key), ensure_ascii=False)
        else:
            content = self._notes.get(key, self._notes["data-structures"])
        return LlmResult(
            content=content,
            input_tokens=240,
            output_tokens=310,
            provider=self.provider_name,
            model="fixture",
            cost_usd=0.0,
        )


def _fixture_outline(user_prompt: str, key: str) -> dict[str, object]:
    """Deterministic outline covering the whole segment list.

    The prompt states `Total segments: N`; splitting into two topics exercises
    the multi-section path without inventing content.
    """
    import re

    match = re.search(r"Total segments:\s*(\d+)", user_prompt)
    count = max(1, int(match.group(1)) if match else 1)
    titles = {
        "data-structures": ("پشته و عملیات آن", "پیاده‌سازی و موارد استفاده"),
        "calculus": ("تعریف مشتق", "قواعد مشتق‌گیری"),
        "physics": ("قانون دوم نیوتن", "انرژی و بقای آن"),
    }
    first, second = titles.get(key, ("بخش اول", "بخش دوم"))
    if count <= 2:
        return {
            "topics": [
                {
                    "title": first,
                    "startSegmentIndex": 0,
                    "endSegmentIndex": count - 1,
                    "summary": "بخش اصلی درس",
                }
            ]
        }
    split = count // 2
    return {
        "topics": [
            {
                "title": first,
                "startSegmentIndex": 0,
                "endSegmentIndex": split - 1,
                "summary": "بخش نخست درس",
            },
            {
                "title": second,
                "startSegmentIndex": split,
                "endSegmentIndex": count - 1,
                "summary": "بخش دوم درس",
            },
        ]
    }


def _fixture_section_blocks(user_prompt: str, key: str) -> list[dict[str, object]]:
    """A small, valid set of draft blocks for a section.

    Drafts deliberately omit id/editedByUser/transcriptId/segmentIndexes: the
    pipeline normalizes those fields. Including one added block exercises the
    faithfulness accounting path.
    """
    import re

    title_match = re.search(r"Topic:\s*(.+)", user_prompt)
    title = title_match.group(1).strip() if title_match else "بخش درس"
    first_start = 0
    first_end = 4500
    range_match = re.search(r"Section range:\s*(\d+)ms-(\d+)ms", user_prompt)
    if range_match:
        first_start = int(range_match.group(1))
        first_end = int(range_match.group(2))

    blocks: list[dict[str, object]] = [
        {
            "type": "heading",
            "origin": "lecture",
            "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
            "uncertain": False,
            "level": 2,
            "text": title,
        },
        {
            "type": "paragraph",
            "origin": "lecture",
            "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
            "uncertain": False,
            "inlines": [
                {"type": "text", "text": "این بخش از درس به "},
                {"type": "bold", "text": title},
                {"type": "text", "text": " می‌پردازد."},
            ],
        },
    ]

    if key == "data-structures":
        blocks.append(
            {
                "type": "definition",
                "origin": "lecture",
                "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
                "uncertain": False,
                "term": "push",
                "definition": "افزودن عنصر به بالای پشته.",
            }
        )
    elif key == "calculus":
        blocks.append(
            {
                "type": "displayFormula",
                "origin": "lecture",
                "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
                "uncertain": False,
                "latex": "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h)-f(x)}{h}",
            }
        )
    elif key == "physics":
        blocks.append(
            {
                "type": "displayFormula",
                "origin": "lecture",
                "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
                "uncertain": False,
                "latex": "F = ma",
            }
        )

    blocks.append(
        {
            "type": "callout",
            "origin": "added",
            "sourceRefs": [{"startMs": first_start, "endMs": first_end}],
            "uncertain": False,
            "variant": "tip",
            "text": "برای مرور سریع، این بخش را با جزوهٔ جلسهٔ قبل مقایسه کن.",
        }
    )
    return blocks


# ---------------------------------------------------------------------------
# OpenAI-compatible provider (gateway failover, retries, circuit breaker)
# ---------------------------------------------------------------------------


class LlmProviderError(Exception):
    """Raised by an LLM provider.

    `status_code` is the HTTP status (or None for local errors).
    `retry_after` is the Retry-After delay in seconds, if the server sent one.
    """

    def __init__(
        self,
        status_code: int | None,
        message: str,
        retry_after: float | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.retry_after = retry_after


class OpenAiCompatibleProvider:
    """Generic provider for any OpenAI-compatible HTTP endpoint.

    * Ordered failover across configured gateways.
    * Per-gateway circuit breaker.
    * Retries with exponential backoff + jitter on 429/5xx, honouring
      Retry-After.
    * Token usage capture from the response (or a deterministic estimate).
    * Cost estimation from the configurable price table.

    Marked untested unless a real endpoint is provided via
    LLM_BASE_URL / LLM_GATEWAYS.
    """

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str = "gpt-4o-mini",
        gateways: list[str] | None = None,
        price_table: dict[str, tuple[float, float]] | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.gateways = [g.rstrip("/") for g in (gateways or []) if g]
        self.price_table = price_table or {}
        self.provider_name = "openai-compatible"
        self._breakers: dict[str, CircuitBreaker] = {
            g: CircuitBreaker() for g in [self.base_url, *self.gateways]
        }

    def _candidate_urls(self) -> list[str]:
        """Gateways in failover order, skipping open circuit breakers."""
        candidates: list[str] = []
        for gateway in self.gateways:
            if self._breakers[gateway].allow():
                candidates.append(gateway)
        if self._breakers[self.base_url].allow():
            candidates.append(self.base_url)
        return candidates

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None,
        temperature: float = 0.0,
    ) -> LlmResult:
        last_error: LlmProviderError | None = None
        for url in self._candidate_urls():
            try:
                return await self._call_once(url, system_prompt, user_prompt, schema, temperature)
            except LlmProviderError as exc:
                last_error = exc
                if exc.status_code in (429, 500, 502, 503, 504):
                    self._breakers[url].record_failure()
                    continue
                raise
        if last_error is not None:
            raise last_error
        raise LlmProviderError(None, "No LLM gateway available")

    async def _call_once(
        self,
        base_url: str,
        system_prompt: str,
        user_prompt: str,
        schema: dict[str, object] | None,
        temperature: float,
    ) -> LlmResult:
        body: dict[str, object] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
        }
        if schema is not None:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "note", "schema": schema},
            }
        else:
            body["response_format"] = {"type": "json_object"}

        last_error: LlmProviderError | None = None
        for attempt in range(6):
            req = urllib.request.Request(
                f"{base_url}/chat/completions",
                data=json.dumps(body).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self.api_key}",
                },
                method="POST",
            )
            try:
                loop = asyncio.get_running_loop()
                response = cast(
                    http.client.HTTPResponse,
                    await loop.run_in_executor(None, _urlopen_request, req),
                )
            except urllib.error.HTTPError as exc:
                body_text = exc.read().decode("utf-8", errors="replace")
                retry_after = self._retry_after(exc)
                if exc.code in (429, 500, 502, 503, 504):
                    delay = retry_after or self._backoff(attempt)
                    last_error = LlmProviderError(
                        exc.code, f"HTTP {exc.code}: {body_text[:200]}", retry_after=delay
                    )
                    if attempt < 5:
                        await asyncio.sleep(delay)
                    continue
                raise LlmProviderError(exc.code, f"HTTP {exc.code}: {body_text[:200]}") from exc
            except (urllib.error.URLError, OSError) as exc:
                raise LlmProviderError(None, f"Upstream error: {exc}") from exc

            try:
                payload = json.loads(response.read().decode("utf-8"))
            except json.JSONDecodeError as exc:
                raise LlmProviderError(None, f"Invalid JSON from gateway: {exc}") from exc

            if "error" in payload:
                err = payload["error"]
                status = int(err.get("code") or 500) if isinstance(err, dict) else 500
                raise LlmProviderError(status, f"Gateway error: {err}")

            choices = payload.get("choices")
            if not isinstance(choices, list) or not choices:
                raise LlmProviderError(None, "Gateway response missing choices")
            choice = choices[0]
            message = choice.get("message") if isinstance(choice, dict) else None
            content = message.get("content") if isinstance(message, dict) else None
            if not isinstance(content, str):
                raise LlmProviderError(None, "Gateway response missing content")
            raw_usage = payload.get("usage")
            usage: dict[str, object] = raw_usage if isinstance(raw_usage, dict) else {}
            input_tokens = _token_count(
                usage.get("prompt_tokens"), self._estimate_tokens(user_prompt + system_prompt)
            )
            output_tokens = _token_count(
                usage.get("completion_tokens"), self._estimate_tokens(content)
            )
            cost = self._estimate_cost(input_tokens, output_tokens)

            self._breakers[base_url].record_success()
            return LlmResult(
                content=content,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                provider=self.provider_name,
                model=self.model,
                cost_usd=cost,
            )

        if last_error is not None:
            raise last_error
        raise LlmProviderError(None, "LLM gateway failed after retries")

    @staticmethod
    def _retry_after(exc: urllib.error.HTTPError) -> float | None:
        try:
            value = exc.headers.get("Retry-After")
            if value is not None:
                return float(value)
        except (ValueError, TypeError, AttributeError):
            pass
        return None

    @staticmethod
    def _backoff(attempt: int) -> float:
        jitter: float = random.uniform(0, 1)
        return min(30.0, float(2**attempt) + jitter)

    def _estimate_tokens(self, text: str) -> int:
        """Rough token estimate: ~4 characters per token."""
        return max(1, len(text) // 4)

    def _estimate_cost(self, input_tokens: int, output_tokens: int) -> float:
        inp_price, out_price = self.price_table.get(self.model, (0.0, 0.0))
        return (input_tokens / 1000.0) * inp_price + (output_tokens / 1000.0) * out_price


def _token_count(value: object, fallback: int) -> int:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0:
        return int(value)
    return fallback


def _urlopen_request(req: urllib.request.Request) -> http.client.HTTPResponse:
    return cast(http.client.HTTPResponse, urllib.request.urlopen(req, timeout=60))


def get_llm_provider() -> LlmProvider:
    settings = get_settings()
    kind = settings.llm_provider
    if kind == "fixture":
        if settings.environment == "production":
            raise LlmProviderError(None, "Fixture LLM provider must never run in production")
        return FixtureLlmProvider()
    if kind == "openai-compatible":
        if not settings.llm_base_url:
            raise LlmProviderError(None, "LLM_BASE_URL is required for openai-compatible provider")
        price_table: dict[str, tuple[float, float]] = {}
        for entry in (settings.llm_price_per_1k_tokens or "").split(","):
            entry = entry.strip()
            if not entry:
                continue
            parts = entry.split(":")
            if len(parts) == 3:
                name, inp, outp = parts
                try:
                    price_table[name.strip()] = (float(inp), float(outp))
                except ValueError:
                    pass
        return OpenAiCompatibleProvider(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key.get_secret_value(),
            model=settings.llm_model,
            gateways=settings.gateways(),
            price_table=price_table,
        )
    raise LlmProviderError(None, f"Unknown LLM provider: {kind}")
