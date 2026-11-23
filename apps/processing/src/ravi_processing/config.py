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


def get_settings() -> Settings:
    return Settings()
