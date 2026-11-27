"""FastAPI app: internal job management API."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

from classor_processing.config import get_settings
from classor_processing.pipeline.state import JobStatus


class CreateJobRequest(BaseModel):
    lecture_session_id: str
    audio_path: str
    glossary: list[tuple[str, list[str]]] = []


class JobResponse(BaseModel):
    id: str
    lecture_session_id: str
    status: str
    stage: str | None = None
    progress_percent: int = 0
    attempt_count: int = 0
    failure_reason: str | None = None


def _check_token(token: str) -> None:
    settings = get_settings()
    if token != settings.internal_token.get_secret_value():
        raise HTTPException(status_code=403, detail="Invalid internal token")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    get_settings()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="Classor Processing",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.get("/healthz")
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/internal/jobs", response_model=JobResponse)
    async def create_job(
        req: CreateJobRequest,
        x_internal_token: str = Header(..., alias="X-Internal-Token"),
    ) -> JobResponse:
        _check_token(x_internal_token)
        # In production, this would create a DB row and enqueue a Celery task
        import uuid

        job_id = str(uuid.uuid4())
        return JobResponse(
            id=job_id,
            lecture_session_id=req.lecture_session_id,
            status=JobStatus.UPLOADED.value,
        )

    @app.get("/internal/jobs/{job_id}", response_model=JobResponse)
    async def get_job(
        job_id: str,
        x_internal_token: str = Header(..., alias="X-Internal-Token"),
    ) -> JobResponse:
        _check_token(x_internal_token)
        return JobResponse(
            id=job_id,
            lecture_session_id="unknown",
            status=JobStatus.UPLOADED.value,
        )

    @app.get("/internal/jobs/by-lecture/{lecture_session_id}")
    async def get_job_by_lecture(
        lecture_session_id: str,
        x_internal_token: str = Header(..., alias="X-Internal-Token"),
    ) -> dict[str, object]:
        _check_token(x_internal_token)
        # In production, query the DB for job + transcript by lecture_session_id
        return {"job": None, "transcript": None}

    return app


app = create_app()
