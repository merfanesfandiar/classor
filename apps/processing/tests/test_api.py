"""Internal note-generation API tests (auth, validation, mapping, privacy)."""

from __future__ import annotations

import logging
import os

import pytest
from fastapi.testclient import TestClient

from classor_processing.main import create_app

pytestmark = pytest.mark.usefixtures("valid_env")


def _headers(token: str | None = None) -> dict[str, str]:
    value = token if token is not None else os.environ["PROCESSING_INTERNAL_TOKEN"]
    return {"X-Internal-Token": value}


def _segments(texts: list[str]) -> list[dict[str, object]]:
    return [
        {
            "startMs": index * 3000,
            "endMs": (index + 1) * 3000,
            "text": text,
        }
        for index, text in enumerate(texts)
    ]


DEFAULT_SEGMENTS = _segments(
    [
        "پشته یک ساختمان دادهٔ LIFO است و عملیات اصلی آن push و pop هستند.",
        "push عنصر جدید را اضافه می‌کند و pop عنصر بالایی را برمی‌دارد.",
        "پیچیدگی زمانی هر دو عملیات ثابت و برابر O(1) است.",
    ]
)


def _body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "lectureTitle": "ساختمان داده",
        "transcriptId": "t1",
        "segments": DEFAULT_SEGMENTS,
    }
    body.update(overrides)
    return body


def test_internal_token_is_required() -> None:
    with TestClient(create_app()) as client:
        response = client.post("/internal/notes/generate", json=_body())
        assert response.status_code == 403
        response = client.post(
            "/internal/notes/generate",
            json=_body(),
            headers=_headers("wrong"),
        )
        assert response.status_code == 403


def test_request_validation_rejects_bad_boundaries() -> None:
    with TestClient(create_app()) as client:
        bad_range = client.post(
            "/internal/notes/generate",
            json=_body(segments=[{"startMs": 5000, "endMs": 1000, "text": "متن"}]),
            headers=_headers(),
        )
        assert bad_range.status_code == 422

        missing_segments = client.post(
            "/internal/notes/generate",
            json={"lectureTitle": "x", "transcriptId": "t1", "segments": []},
            headers=_headers(),
        )
        assert missing_segments.status_code == 422

        bad_detail = client.post(
            "/internal/notes/generate",
            json=_body(detailLevel="huge"),
            headers=_headers(),
        )
        assert bad_detail.status_code == 422


def test_generate_returns_validated_document() -> None:
    with TestClient(create_app()) as client:
        response = client.post("/internal/notes/generate", json=_body(), headers=_headers())
    assert response.status_code == 200
    data = response.json()
    document = data["document"]
    assert document["version"] == 1
    assert document["metadata"]["promptTemplateVersion"] == "notes/v1"
    assert document["blocks"], "expected generated blocks"
    assert all(block["origin"] in ("lecture", "added") for block in document["blocks"])
    assert data["freshCalls"] >= 1
    assert "coverageRatio" in data
    assert "tokenUsage" in data


def test_provider_budget_is_enforced_and_hidden_from_user() -> None:
    with TestClient(create_app()) as client:
        response = client.post(
            "/internal/notes/generate",
            json=_body(budgetLimit=10),
            headers=_headers(),
        )
    assert response.status_code == 429
    assert response.json() == {"detail": {"code": "BUDGET_EXCEEDED"}}


def test_malformed_output_maps_to_generation_code() -> None:
    with TestClient(create_app()) as client:
        response = client.post(
            "/internal/notes/generate",
            json=_body(
                segments=_segments(
                    [
                        "این جمله شامل [sim:invalid-json] است و باید خطای خروجی بدهد.",
                        "جملهٔ دوم درس.",
                    ]
                )
            ),
            headers=_headers(),
        )
    assert response.status_code == 422
    assert response.json() == {"detail": {"code": "llm_output_not_json"}}


def test_provider_failure_maps_to_unavailable() -> None:
    with TestClient(create_app()) as client:
        response = client.post(
            "/internal/notes/generate",
            json=_body(
                segments=_segments(
                    [
                        "این جمله شامل [sim:rate-limit] است.",
                        "جملهٔ دوم درس.",
                    ]
                )
            ),
            headers=_headers(),
        )
    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "LLM_RATE_LIMITED"}}


def test_section_regeneration_endpoint() -> None:
    with TestClient(create_app()) as client:
        response = client.post(
            "/internal/notes/regenerate-section",
            json={
                "transcriptId": "t1",
                "topicTitle": "پشته",
                "topicSummary": "مرور",
                "segments": DEFAULT_SEGMENTS,
            },
            headers=_headers(),
        )
    assert response.status_code == 200
    data = response.json()
    assert data["blocks"]
    assert len({block["id"] for block in data["blocks"]}) == len(data["blocks"])


def test_logs_never_contain_transcript_or_output(
    caplog: pytest.LogCaptureFixture,
) -> None:
    lecture_text = "جملهٔ محرمانهٔ کلاس که نباید در لاگ باشد"
    with caplog.at_level(logging.INFO):
        with TestClient(create_app()) as client:
            response = client.post(
                "/internal/notes/generate",
                json=_body(segments=_segments([lecture_text, "جملهٔ دوم درس."])),
                headers=_headers(),
            )
    assert response.status_code == 200
    joined = "\n".join(record.getMessage() for record in caplog.records)
    assert lecture_text not in joined
    assert "Topic:" not in joined
    assert "blocks=" in joined


def test_enqueue_job_requires_valid_payload_and_token() -> None:
    with TestClient(create_app()) as client:
        unauthorized = client.post(
            "/internal/jobs",
            json={"job_id": "j1", "lecture_session_id": "l1"},
        )
        assert unauthorized.status_code == 403
        missing_job = client.post("/internal/jobs", json={}, headers=_headers())
        assert missing_job.status_code == 422


def test_enqueue_job_calls_celery_and_maps_broker_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import classor_processing.tasks as tasks

    enqueued: list[str] = []
    monkeypatch.setattr(tasks, "enqueue_job", lambda job_id: enqueued.append(job_id))
    with TestClient(create_app()) as client:
        response = client.post(
            "/internal/jobs",
            json={
                "job_id": "job-abc",
                "lecture_session_id": "lec-1",
                "audio_storage_key": "lectures/lec-1/a.m4a",
            },
            headers=_headers(),
        )
    assert response.status_code == 200
    assert response.json()["id"] == "job-abc"
    assert enqueued == ["job-abc"]

    def fail(_job_id: str) -> None:
        raise tasks.EnqueueError("broker down")

    monkeypatch.setattr(tasks, "enqueue_job", fail)
    with TestClient(create_app()) as client:
        failed = client.post(
            "/internal/jobs",
            json={"job_id": "job-abc", "lecture_session_id": "lec-1"},
            headers=_headers(),
        )
    assert failed.status_code == 503
    assert failed.json() == {"detail": {"code": "PROCESSING_UNAVAILABLE"}}
