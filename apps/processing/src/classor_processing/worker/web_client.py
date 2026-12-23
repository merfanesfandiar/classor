"""HTTP client for the web app's internal processing API.

The Python service never writes rows directly. Every state transition goes
through authenticated internal callbacks so the web app stays the single
source of truth and enforces its state machine.
"""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Protocol, cast

from classor_processing.config import get_settings


class WebCallbackError(RuntimeError):
    """The web app rejected or failed a callback."""

    def __init__(self, status: int, code: str = "") -> None:
        super().__init__(f"web callback failed: status={status} code={code}")
        self.status = status
        self.code = code


class WebClient(Protocol):
    async def claim_job(self, job_id: str, worker_id: str) -> dict[str, Any] | None: ...

    async def patch_job(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]: ...

    async def put_transcript(
        self,
        job_id: str,
        version: str,
        language: str,
        segments: list[dict[str, Any]],
    ) -> None: ...

    async def complete_job(self, job_id: str) -> None: ...

    async def fail_job(self, job_id: str, payload: dict[str, Any]) -> None: ...

    async def download_audio(self, url: str, destination: str) -> None: ...


class HttpWebClient:
    """Stdlib HTTP transport so no extra runtime dependency is required."""

    def __init__(
        self,
        base_url: str | None = None,
        token: str | None = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        settings = get_settings()
        self.base_url = (base_url or str(settings.web_internal_url)).rstrip("/")
        self.token = token or settings.internal_token.get_secret_value()
        self.timeout_seconds = timeout_seconds

    def _request_sync(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
    ) -> tuple[int, dict[str, Any]]:
        url = f"{self.base_url}{path}"
        data = None
        headers = {"X-Internal-Token": self.token}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:  # noqa: S310
                body = response.read().decode("utf-8")
                status = response.status
        except urllib.error.HTTPError as exc:
            status = exc.code
            body = exc.read().decode("utf-8", errors="replace")
        except OSError as exc:
            raise WebCallbackError(0, type(exc).__name__) from exc
        parsed: Any = None
        if body:
            try:
                parsed = json.loads(body)
            except json.JSONDecodeError:
                parsed = None
        result: dict[str, Any] = cast(dict[str, Any], parsed) if isinstance(parsed, dict) else {}
        return status, result

    async def _request(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
    ) -> tuple[int, dict[str, Any]]:
        status, result = await asyncio.to_thread(self._request_sync, method, path, payload)
        if status >= 500 or status == 0:
            error = result.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code)
        return status, result

    async def claim_job(self, job_id: str, worker_id: str) -> dict[str, Any] | None:
        status, body = await self._request(
            "POST",
            f"/api/v1/internal/processing/jobs/{job_id}",
            {"workerId": worker_id},
        )
        if status == 200:
            return body
        if status == 409:
            return None
        error = body.get("error")
        code = str(error.get("code", "")) if isinstance(error, dict) else ""
        raise WebCallbackError(status, code)

    async def patch_job(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        status, body = await self._request(
            "PATCH",
            f"/api/v1/internal/processing/jobs/{job_id}",
            payload,
        )
        if status == 409:
            error = body.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code or "CANCELLED")
        if status != 200:
            error = body.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code)
        return body

    async def put_transcript(
        self,
        job_id: str,
        version: str,
        language: str,
        segments: list[dict[str, Any]],
    ) -> None:
        status, body = await self._request(
            "PUT",
            f"/api/v1/internal/processing/jobs/{job_id}?version={version}",
            {"language": language, "segments": segments},
        )
        if status != 200:
            error = body.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code)

    async def complete_job(self, job_id: str) -> None:
        status, body = await self._request(
            "POST",
            f"/api/v1/internal/processing/jobs/{job_id}/complete",
        )
        if status != 200:
            error = body.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code)

    async def fail_job(self, job_id: str, payload: dict[str, Any]) -> None:
        status, body = await self._request(
            "POST",
            f"/api/v1/internal/processing/jobs/{job_id}/fail",
            payload,
        )
        if status != 200:
            error = body.get("error")
            code = str(error.get("code", "")) if isinstance(error, dict) else ""
            raise WebCallbackError(status, code)

    def _download_sync(self, url: str, destination: str) -> None:
        request = urllib.request.Request(url, method="GET")
        with (
            urllib.request.urlopen(request, timeout=300) as response,  # noqa: S310
            open(destination, "wb") as handle,
        ):
            while chunk := response.read(1024 * 1024):
                handle.write(chunk)

    async def download_audio(self, url: str, destination: str) -> None:
        await asyncio.to_thread(self._download_sync, url, destination)


@dataclass
class RecordingWebClient:
    """In-memory fake used by tests (never wired into runtime)."""

    bundle: dict[str, Any]

    def __post_init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any] | None]] = []
        self.checkpoint: dict[str, Any] | None = None
        self.raw_transcript: list[dict[str, Any]] | None = None
        self.corrected_transcript: list[dict[str, Any]] | None = None
        self.completed = False
        self.failures: list[dict[str, Any]] = []
        self.patches: list[dict[str, Any]] = []
        self.cancelled = False

    async def claim_job(self, job_id: str, worker_id: str) -> dict[str, Any] | None:
        self.calls.append(("claim", job_id, {"workerId": worker_id}))
        bundle = dict(self.bundle)
        bundle["job"] = {**bundle.get("job", {}), "id": job_id, "workerId": worker_id}
        return bundle

    async def patch_job(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        self.calls.append(("patch", job_id, payload))
        self.patches.append(payload)
        if self.cancelled:
            raise WebCallbackError(409, "CANCELLED")
        if "checkpoint" in payload:
            self.checkpoint = cast(dict[str, Any], payload["checkpoint"])
        return {"job": {"id": job_id, **payload}}

    async def put_transcript(
        self,
        job_id: str,
        version: str,
        language: str,
        segments: list[dict[str, Any]],
    ) -> None:
        self.calls.append(("put", job_id, {"version": version, "language": language}))
        if version == "raw":
            self.raw_transcript = segments
        else:
            self.corrected_transcript = segments

    async def complete_job(self, job_id: str) -> None:
        self.calls.append(("complete", job_id, None))
        self.completed = True

    async def fail_job(self, job_id: str, payload: dict[str, Any]) -> None:
        self.calls.append(("fail", job_id, payload))
        self.failures.append(payload)

    async def download_audio(self, url: str, destination: str) -> None:
        self.calls.append(("download", url, None))
        source = self.bundle.get("_audio_source")
        if not isinstance(source, str):
            raise RuntimeError("missing fake audio source")
        import shutil

        shutil.copyfile(source, destination)
