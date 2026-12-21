"""LLM call cache: the mechanism that makes note generation resumable.

Generation is split into an outline call and one call per section. A lecture
can take minutes and a provider can fail halfway through; re-running the whole
job must not re-pay for work that already succeeded. Every structured call is
keyed by a hash of its exact inputs (template version, model, system prompt,
user prompt, schema, temperature) and the result is stored verbatim.

The cache is deliberately boring: a protocol plus an in-memory implementation
for tests and a JSON-on-disk implementation for the service. Disk writes are
atomic (temp file + replace) so a killed process never leaves a half-written
entry behind.

Cache entries contain model output, which may echo transcript content. The
disk cache therefore lives in a private directory (LLM_CACHE_DIR) with
owner-only permissions and is never served to clients or logged.
"""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from pathlib import Path
from typing import Protocol

from classor_processing.providers.llm import LlmProvider, LlmResult


def cache_key(
    *,
    provider_name: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    schema: dict[str, object] | None,
    temperature: float,
) -> str:
    """Stable hash of everything that determines a structured call's output."""
    payload = {
        "provider": provider_name,
        "model": model,
        "system": system_prompt,
        "user": user_prompt,
        "schema": schema,
        "temperature": temperature,
    }
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


class LlmCallCache(Protocol):
    def get(self, key: str) -> LlmResult | None: ...

    def put(self, key: str, result: LlmResult) -> None: ...


class MemoryLlmCache:
    """Process-local cache used by tests and short-lived runs."""

    def __init__(self) -> None:
        self._entries: dict[str, LlmResult] = {}

    def get(self, key: str) -> LlmResult | None:
        return self._entries.get(key)

    def put(self, key: str, result: LlmResult) -> None:
        self._entries[key] = result

    def __len__(self) -> int:
        return len(self._entries)


class DiskLlmCache:
    """JSON-on-disk cache that survives a process restart (kill-and-resume)."""

    def __init__(self, directory: str | Path) -> None:
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)

    def _path(self, key: str) -> Path:
        return self.directory / f"{key}.json"

    def get(self, key: str) -> LlmResult | None:
        path = self._path(key)
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            return None
        return LlmResult(
            content=str(data["content"]),
            input_tokens=int(data["inputTokens"]),
            output_tokens=int(data["outputTokens"]),
            provider=str(data["provider"]),
            model=str(data["model"]),
            cost_usd=float(data.get("costUsd", 0.0)),
            cached=True,
        )

    def put(self, key: str, result: LlmResult) -> None:
        path = self._path(key)
        payload = {
            "content": result.content,
            "inputTokens": result.input_tokens,
            "outputTokens": result.output_tokens,
            "provider": result.provider,
            "model": result.model,
            "costUsd": result.cost_usd,
        }
        fd, temp_name = tempfile.mkstemp(dir=self.directory, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(payload, handle, ensure_ascii=False)
            os.replace(temp_name, path)
        finally:
            if os.path.exists(temp_name):
                os.unlink(temp_name)


class CachingLlmProvider:
    """Wraps a provider and serves repeated structured calls from the cache.

    Only successful calls are cached. A cached result is returned with
    `cached=True` and zero tokens/cost: the work was paid for by the earlier
    run, so the current run's budget and usage records must not be charged
    twice.
    """

    def __init__(self, inner: LlmProvider, cache: LlmCallCache) -> None:
        self.inner = inner
        self.cache = cache
        self.provider_name = inner.provider_name
        self.model = inner.model

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        schema: dict[str, object] | None,
        temperature: float = 0.0,
    ) -> LlmResult:
        key = cache_key(
            provider_name=self.inner.provider_name,
            model=self.inner.model,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            schema=schema,
            temperature=temperature,
        )
        cached = self.cache.get(key)
        if cached is not None:
            return LlmResult(
                content=cached.content,
                input_tokens=0,
                output_tokens=0,
                provider=cached.provider,
                model=cached.model,
                cost_usd=0.0,
                cached=True,
            )
        result = await self.inner.generate_structured(
            system_prompt,
            user_prompt,
            schema=schema,
            temperature=temperature,
        )
        self.cache.put(key, result)
        return result
