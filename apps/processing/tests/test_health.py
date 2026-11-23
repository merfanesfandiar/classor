import pytest
from fastapi.testclient import TestClient

from classor_processing.main import create_app


@pytest.mark.usefixtures("valid_env")
def test_healthz_reports_ok() -> None:
    with TestClient(create_app()) as client:
        response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
