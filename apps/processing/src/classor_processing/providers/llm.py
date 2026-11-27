"""LLM provider interface and implementations."""

from __future__ import annotations

import os
from typing import Protocol


class LlmProvider(Protocol):
    async def generate(
        self, system_prompt: str, user_prompt: str, *, temperature: float = 0.0
    ) -> str: ...


class FixtureLlmProvider:
    """Returns canned responses from a fixtures directory for tests."""

    def __init__(self, fixtures_dir: str | None = None) -> None:
        self.fixtures_dir = fixtures_dir or os.environ.get("LLM_FIXTURES_DIR", "/tmp/llm-fixtures")  # noqa: S108
        self.provider_name = "fixture"

    async def generate(
        self, system_prompt: str, user_prompt: str, *, temperature: float = 0.0
    ) -> str:
        # Return the user prompt unchanged (identity) for basic tests
        # In practice, fixtures would be matched by content hash
        return user_prompt


class OpenAiCompatibleProvider:
    """Generic provider for any OpenAI-compatible HTTP endpoint.

    Disabled by default (llm_provider=fixture). Marked as untested unless
    a real endpoint is provided.
    """

    def __init__(self, base_url: str, api_key: str, model: str = "gpt-4o-mini") -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.provider_name = "openai-compatible"

    async def generate(
        self, system_prompt: str, user_prompt: str, *, temperature: float = 0.0
    ) -> str:
        import httpx

        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                f"{self.base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.api_key}"},
                json={
                    "model": self.model,
                    "temperature": temperature,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            response.raise_for_status()
            data = response.json()
            return str(data["choices"][0]["message"]["content"])


def get_llm_provider() -> LlmProvider:
    from classor_processing.config import get_settings

    settings = get_settings()
    kind = settings.llm_provider
    if kind == "fixture":
        return FixtureLlmProvider()
    if kind == "openai-compatible":
        if not settings.llm_base_url:
            raise ValueError("LLM_BASE_URL is required for openai-compatible provider")
        return OpenAiCompatibleProvider(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key.get_secret_value(),
        )
    raise ValueError(f"Unknown LLM provider: {kind}")
