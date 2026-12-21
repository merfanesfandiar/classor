"""FastAPI app: internal processing API (jobs + note generation).

Only reachable on the private network and every request must present the
shared internal token. Request/response bodies are validated at the boundary.
Logs contain ids, sizes, latency and status only — never transcript text,
prompts, or model output.
"""

from __future__ import annotations

import logging
import secrets
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from classor_processing.config import get_settings
from classor_processing.pipeline.budget import BudgetExceededError
from classor_processing.pipeline.generate import (
    NoteGenerationError,
    run_generation_pipeline,
    run_section_generation,
)
from classor_processing.pipeline.state import JobStatus
from classor_processing.providers.llm import LlmProviderError
from classor_processing.providers.stt import Segment

logger = logging.getLogger("classor_processing")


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


class SegmentInput(BaseModel):
    """One corrected transcript segment supplied by the web app."""

    model_config = ConfigDict(populate_by_name=True)

    start_ms: int = Field(alias="startMs", ge=0)
    end_ms: int = Field(alias="endMs", ge=0)
    text: str = Field(min_length=1, max_length=40_000)
    confidence: float | None = Field(default=None, ge=0, le=1)
    index: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def ordered_range(self) -> SegmentInput:
        if self.end_ms < self.start_ms:
            raise ValueError("endMs must be >= startMs")
        return self


class GenerateNoteRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    lecture_title: str = Field(alias="lectureTitle", min_length=1, max_length=300)
    transcript_id: str = Field(alias="transcriptId", min_length=1, max_length=200)
    segments: list[SegmentInput] = Field(min_length=1, max_length=10_000)
    detail_level: Literal["brief", "standard", "detailed"] = Field(
        default="standard", alias="detailLevel"
    )
    include_added_explanations: bool = Field(default=True, alias="includeAddedExplanations")
    glossary: list[tuple[str, list[str]]] = Field(default_factory=list, max_length=2_000)
    budget_limit: int | None = Field(default=None, alias="budgetLimit", ge=0)
    # Remaining tokens allowed for this user across all lectures (computed by
    # the web app from usage_records). Zero/None means no user-level cap.
    user_budget_remaining: int | None = Field(default=None, alias="userBudgetRemaining", ge=0)


def _effective_budget_limit(req: GenerateNoteRequest) -> int | None:
    settings = get_settings()
    limits = [
        limit
        for limit in (
            req.budget_limit,
            req.user_budget_remaining,
            settings.llm_token_budget_per_lecture,
        )
        if limit is not None and limit > 0
    ]
    return min(limits) if limits else None


class GenerateSectionRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    transcript_id: str = Field(alias="transcriptId", min_length=1, max_length=200)
    topic_title: str = Field(alias="topicTitle", min_length=1, max_length=300)
    topic_summary: str = Field(default="", alias="topicSummary", max_length=1_000)
    segments: list[SegmentInput] = Field(min_length=1, max_length=10_000)
    detail_level: Literal["brief", "standard", "detailed"] = Field(
        default="standard", alias="detailLevel"
    )
    include_added_explanations: bool = Field(default=True, alias="includeAddedExplanations")
    glossary: list[tuple[str, list[str]]] = Field(default_factory=list, max_length=2_000)


class GenerateNoteResponse(BaseModel):
    document: dict[str, object]
    token_usage: dict[str, int] = Field(alias="tokenUsage")
    estimated_cost_usd: float = Field(alias="estimatedCostUsd")
    model: str
    gateway: str
    prompt_template_version: str = Field(alias="promptTemplateVersion")
    timings_ms: dict[str, float] = Field(alias="timingsMs")
    warnings: list[str]
    coverage_ratio: float = Field(alias="coverageRatio")
    added_ratio: float = Field(alias="addedRatio")
    fresh_calls: int = Field(alias="freshCalls")
    cached_calls: int = Field(alias="cachedCalls")

    model_config = ConfigDict(populate_by_name=True)


class GenerateSectionResponse(BaseModel):
    blocks: list[dict[str, object]]
    token_usage: dict[str, int] = Field(alias="tokenUsage")
    estimated_cost_usd: float = Field(alias="estimatedCostUsd")
    warnings: list[str]
    fresh_calls: int = Field(alias="freshCalls")
    cached_calls: int = Field(alias="cachedCalls")

    model_config = ConfigDict(populate_by_name=True)


def _check_token(token: str | None) -> None:
    settings = get_settings()
    expected = settings.internal_token.get_secret_value()
    if token is None or not secrets.compare_digest(token, expected):
        raise HTTPException(status_code=403, detail="Invalid internal token")


def _to_segments(items: list[SegmentInput]) -> list[Segment]:
    return [
        Segment(
            start_ms=item.start_ms,
            end_ms=item.end_ms,
            text=item.text,
            confidence=item.confidence,
            original_index=item.index,
        )
        for item in items
    ]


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

    @app.exception_handler(NoteGenerationError)
    async def on_generation_error(_request: Request, exc: NoteGenerationError) -> JSONResponse:
        logger.warning("note generation rejected: code=%s", exc.code)
        return JSONResponse(
            status_code=422,
            content={"detail": {"code": exc.code}},
            headers={"Cache-Control": "no-store"},
        )

    @app.exception_handler(BudgetExceededError)
    async def on_budget_error(_request: Request, exc: BudgetExceededError) -> JSONResponse:
        logger.warning("note generation budget exceeded: limit=%s", exc.limit)
        return JSONResponse(
            status_code=429,
            content={"detail": {"code": exc.code}},
            headers={"Cache-Control": "no-store"},
        )

    @app.exception_handler(LlmProviderError)
    async def on_provider_error(_request: Request, exc: LlmProviderError) -> JSONResponse:
        logger.warning(
            "llm provider failure: status_code=%s retry_after=%s",
            exc.status_code,
            exc.retry_after,
        )
        code = "LLM_RATE_LIMITED" if exc.status_code == 429 else "LLM_UNAVAILABLE"
        return JSONResponse(
            status_code=503,
            content={"detail": {"code": code}},
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/healthz")
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/internal/jobs", response_model=JobResponse)
    async def create_job(
        req: CreateJobRequest,
        x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
    ) -> JobResponse:
        _check_token(x_internal_token)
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
        x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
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
        x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
    ) -> dict[str, object]:
        _check_token(x_internal_token)
        return {"job": None, "transcript": None}

    @app.post("/internal/notes/generate", response_model=GenerateNoteResponse)
    async def generate_note(
        req: GenerateNoteRequest,
        x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
    ) -> GenerateNoteResponse:
        _check_token(x_internal_token)
        started = time.perf_counter()
        result = await run_generation_pipeline(
            lecture_title=req.lecture_title,
            transcript_id=req.transcript_id,
            segments=_to_segments(req.segments),
            glossary=req.glossary,
            detail_level=req.detail_level,
            include_added_explanations=req.include_added_explanations,
            budget_limit=_effective_budget_limit(req),
        )
        logger.info(
            "note generated: segments=%d blocks=%d fresh_calls=%d cached_calls=%d duration_ms=%.1f",
            len(req.segments),
            len(result.note_document.blocks),
            result.fresh_calls,
            result.cached_calls,
            (time.perf_counter() - started) * 1000.0,
        )
        return GenerateNoteResponse(
            document=result.note_document.model_dump(by_alias=True, exclude_none=True),
            token_usage=result.token_usage,
            estimated_cost_usd=result.estimated_cost_usd,
            model=result.model,
            gateway=result.gateway,
            prompt_template_version=result.prompt_template_version,
            timings_ms=result.timings_ms,
            warnings=result.warnings,
            coverage_ratio=result.coverage_ratio,
            added_ratio=result.added_ratio,
            fresh_calls=result.fresh_calls,
            cached_calls=result.cached_calls,
        )

    @app.post("/internal/notes/regenerate-section", response_model=GenerateSectionResponse)
    async def regenerate_section(
        req: GenerateSectionRequest,
        x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
    ) -> GenerateSectionResponse:
        _check_token(x_internal_token)
        result = await run_section_generation(
            transcript_id=req.transcript_id,
            topic_title=req.topic_title,
            topic_summary=req.topic_summary,
            segments=_to_segments(req.segments),
            glossary=req.glossary,
            detail_level=req.detail_level,
            include_added_explanations=req.include_added_explanations,
        )
        logger.info(
            "section regenerated: segments=%d blocks=%d",
            len(req.segments),
            len(result.blocks),
        )
        return GenerateSectionResponse(
            blocks=result.blocks,
            token_usage=result.token_usage,
            estimated_cost_usd=result.estimated_cost_usd,
            warnings=result.warnings,
            fresh_calls=result.fresh_calls,
            cached_calls=result.cached_calls,
        )

    return app


app = create_app()
