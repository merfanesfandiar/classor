"""Boot-time configuration validation. The service refuses to start if invalid."""

from __future__ import annotations

from pydantic import AnyUrl, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PROCESSING_", env_file=".env", extra="ignore")

    database_url: AnyUrl
    redis_url: AnyUrl
    s3_endpoint: AnyUrl
    s3_bucket: str = Field(min_length=1)
    s3_access_key: str = Field(min_length=1)
    s3_secret_key: SecretStr
    internal_token: SecretStr = Field(min_length=32)
    # Web app internal origin used by workers for job claims, checkpoints,
    # transcript persistence and completion callbacks.
    web_internal_url: AnyUrl = AnyUrl("http://localhost:3000")
    stt_provider: str = Field(default="fixture")
    stt_model_path: str = Field(default="")
    stt_language: str = Field(default="fa")
    stt_fixtures_dir: str = Field(default="")
    chunk_seconds: int = Field(default=30, ge=5, le=120)
    chunk_overlap_seconds: int = Field(default=2, ge=0, le=10)
    retry_backoff_seconds: int = Field(default=10, ge=0)
    llm_provider: str = Field(default="fixture")
    llm_model: str = Field(default="gpt-4o-mini")
    llm_base_url: str = Field(default="")
    llm_api_key: SecretStr = Field(default=SecretStr(""))
    llm_gateways: str = Field(default="")  # comma-separated base URLs for ordered failover
    environment: str = Field(default="development")
    audio_retention_days: int = Field(default=0)  # 0 = keep forever
    max_audio_duration_seconds: int = Field(default=10800)  # 3 hours
    max_audio_size_bytes: int = Field(default=2_000_000_000)  # 2 GB

    # Token budgets (0 = unlimited). Enforced per-user and per-lecture during
    # generation. A clear Persian error is returned when exceeded.
    llm_token_budget_per_user: int = Field(default=0)
    llm_token_budget_per_lecture: int = Field(default=0)

    # Directory for the LLM call cache (empty = in-memory only). Set to a
    # persistent private directory so a killed generation resumes without
    # re-paying for completed calls.
    llm_cache_dir: str = Field(default="")

    # Estimated cost per 1,000 tokens, keyed by model name (USD).
    # Example: llm_price_per_1k_tokens='gpt-4o-mini:0.00015:0.0006'
    # (input_price:output_price per 1k tokens; divide per-1M prices by 1000)
    llm_price_per_1k_tokens: str = Field(default="")

    def gateways(self) -> list[str]:
        """Ordered list of LLM gateway base URLs for failover."""
        return [g.strip() for g in (self.llm_gateways or "").split(",") if g.strip()]

    def price_per_1k_tokens(self, model: str) -> tuple[float, float] | None:
        """Return (input_price, output_price) per 1k tokens for a model, or None."""
        for entry in (self.llm_price_per_1k_tokens or "").split(","):
            entry = entry.strip()
            if not entry:
                continue
            parts = entry.split(":")
            if len(parts) != 3:
                continue
            name, inp, outp = parts
            if name.strip() == model:
                try:
                    return float(inp), float(outp)
                except ValueError:
                    return None
        return None

    def validate_provider(self) -> None:
        if self.llm_provider not in ("fixture", "openai-compatible"):
            raise ValueError(f"Unknown LLM provider: {self.llm_provider}")
        if self.stt_provider not in ("fixture", "mlx", "cuda"):
            raise ValueError(f"Unknown STT provider: {self.stt_provider}")
        if self.environment == "production":
            if self.stt_provider == "fixture":
                raise ValueError("Fixture STT provider must never run in production")
            if self.llm_provider == "fixture":
                raise ValueError("Fixture LLM provider must never run in production")
        if self.llm_provider == "openai-compatible" and not self.llm_base_url:
            raise ValueError("LLM_BASE_URL is required for openai-compatible provider")


def get_settings() -> Settings:
    settings = Settings()
    settings.validate_provider()
    return settings
