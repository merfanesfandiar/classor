import pytest
from pydantic import ValidationError

from classor_processing.config import Settings
from tests.conftest import VALID_ENV


def _settings_kwargs() -> dict[str, str]:
    return {key.removeprefix("PROCESSING_").lower(): value for key, value in VALID_ENV.items()}


def test_valid_configuration_parses() -> None:
    settings = Settings(_env_file=None, **_settings_kwargs())
    assert settings.s3_bucket == "classor-uploads"


def test_missing_required_variable_is_rejected() -> None:
    kwargs = _settings_kwargs()
    del kwargs["database_url"]
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **kwargs)


def test_weak_internal_token_is_rejected() -> None:
    kwargs = _settings_kwargs() | {"internal_token": "short"}
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **kwargs)
