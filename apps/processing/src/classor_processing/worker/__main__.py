"""Run one lecture job in the foreground (dev/debug without Celery)."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys

from classor_processing.worker.pipeline_worker import run_worker_job


def main() -> int:
    parser = argparse.ArgumentParser(description="Run a single Classor transcription job")
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--worker-id", default=f"cli-{os.getpid()}")
    args = parser.parse_args()
    outcome = asyncio.run(run_worker_job(args.job_id, worker_id=args.worker_id))
    print(
        json.dumps(
            {
                "status": outcome.status,
                "attempts": outcome.attempt_count,
                "chunks_total": outcome.chunks_total,
                "chunks_transcribed": outcome.chunks_transcribed,
                "segments": outcome.segments,
                "method": outcome.method,
                "failure_code": outcome.failure_code,
            }
        )
    )
    return 0 if outcome.status in ("completed", "cancelled", "not_claimable") else 1


if __name__ == "__main__":
    sys.exit(main())
