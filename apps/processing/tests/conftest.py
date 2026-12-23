"""Shared fixtures: a valid dev configuration injected via environment."""

from collections.abc import Iterator

import pytest

VALID_ENV = {
    "PROCESSING_DATABASE_URL": "postgresql://classor:classor_dev_only@localhost:5432/classor",
    "PROCESSING_REDIS_URL": "redis://localhost:6379",
    "PROCESSING_S3_ENDPOINT": "http://localhost:9000",
    "PROCESSING_S3_BUCKET": "classor-uploads",
    "PROCESSING_S3_ACCESS_KEY": "classor_dev_only",
    "PROCESSING_S3_SECRET_KEY": "classor_dev_only_secret",
    "PROCESSING_INTERNAL_TOKEN": "dev-only-internal-token-change-me-0123456789",
    "PROCESSING_WEB_INTERNAL_URL": "http://localhost:3000",
}


@pytest.fixture
def valid_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for key, value in VALID_ENV.items():
        monkeypatch.setenv(key, value)
    yield


@pytest.fixture
def anyio_backend() -> str:
    """Run async tests on asyncio only (trio is not a dependency)."""
    return "asyncio"
