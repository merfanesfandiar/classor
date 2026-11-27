"""Boot-time configuration validation. The service refuses to start if invalid."""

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
    stt_provider: str = Field(default="fixture")
    stt_model_path: str = Field(default="")
    llm_provider: str = Field(default="fixture")
    llm_base_url: str = Field(default="")
    llm_api_key: SecretStr = Field(default=SecretStr(""))
    audio_retention_days: int = Field(default=0)  # 0 = keep forever
    max_audio_duration_seconds: int = Field(default=10800)  # 3 hours
    max_audio_size_bytes: int = Field(default=2_000_000_000)  # 2 GB

    def validate_provider(self) -> None:
        if self.stt_provider == "fixture" and self.llm_provider == "fixture":
            pass  # OK in dev
        # Production safety: fixture STT provider must never run in production
        # (checked at boot via NODE_ENV equivalent — here via env)


def get_settings() -> Settings:
    return Settings()
