"""Celery tasks for lecture transcription.

Redis is only a delivery mechanism; the durable job state, attempts and
checkpoint live in the web-owned PostgreSQL tables. Losing a queue message
never loses work — the web retry endpoint re-enqueues the same job id.
"""

from __future__ import annotations

import os
import socket
from typing import NoReturn, Protocol

from celery import Celery

from classor_processing.config import get_settings
from classor_processing.worker.pipeline_worker import run_worker_job_sync

celery_app = Celery(
    "classor_processing",
    broker=os.environ.get("PROCESSING_REDIS_URL", "redis://localhost:6379/0"),
)
celery_app.conf.update(
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_track_started=True,
    broker_connection_retry_on_startup=True,
)


class _BoundTask(Protocol):
    """The slice of Celery's bound-task API used by the task body."""

    def retry(self, *, countdown: int) -> NoReturn: ...


class EnqueueError(RuntimeError):
    """The broker did not accept the task."""


def _worker_id() -> str:
    return f"worker-{socket.gethostname()}-{os.getpid()}"


@celery_app.task(bind=True, name="classor.process_lecture_job", max_retries=10)
def process_lecture_job(self: _BoundTask, job_id: str) -> dict[str, object]:
    outcome = run_worker_job_sync(job_id, _worker_id())
    if outcome.status == "retry":
        settings = get_settings()
        exponent = min(max(outcome.attempt_count - 1, 0), 5)
        countdown = max(1, settings.retry_backoff_seconds * (2**exponent))
        raise self.retry(countdown=countdown)
    return {
        "job_id": job_id,
        "status": outcome.status,
        "attempts": outcome.attempt_count,
        "chunks_total": outcome.chunks_total,
        "segments": outcome.segments,
        "method": outcome.method,
    }


def enqueue_job(job_id: str) -> None:
    """Push a job id to Redis. Raises EnqueueError when the broker is down."""
    try:
        process_lecture_job.apply_async(args=[job_id], retry=False)
    except Exception as exc:
        raise EnqueueError("failed to enqueue transcription job") from exc
