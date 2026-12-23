import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { getEnv } from "@/env";
import {
  completeMultipartUpload,
  deleteObject,
  downloadObjectToFile,
  listUploadedParts,
} from "@/server/storage/s3";
import { probeAudioFile } from "@/server/audio/probe";
import { toJobSummary } from "@/server/audio/upload";
import { enqueueLectureJob } from "@/server/processing/client";
import { updateJob } from "@/server/data/processing-jobs";
import { fa } from "@/i18n/fa";

type RouteContext = {
  params: Promise<{ id: string; audioFileId: string }>;
};

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, audioFileId } = await context.params;
    const lectureId = uuidParam(id);
    const fileId = uuidParam(audioFileId);
    const { scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");

    const audioFile = await scope.audio.findById(lectureId, fileId);
    if (!audioFile) throw new AppError("UPLOAD_NOT_FOUND");

    if (audioFile.status === "uploaded") {
      const job = await scope.jobs.findForLecture(lectureId);
      return Response.json(
        {
          audioFileId: audioFile.id,
          durationMs: audioFile.durationMs,
          job: toJobSummary(job),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (audioFile.status !== "pending" || !audioFile.uploadId) {
      throw new AppError("UPLOAD_NOT_FOUND");
    }

    const env = getEnv();
    const partsCount = audioFile.partsCount ?? 0;
    const parts = await listUploadedParts(
      audioFile.storageKey,
      audioFile.uploadId,
    );
    const byNumber = new Map(parts.map((part) => [part.partNumber, part]));
    if (byNumber.size !== partsCount) {
      throw new AppError("VALIDATION_FAILED", {
        upload: fa.errors.uploadIncomplete,
      });
    }
    const ordered = [];
    let totalSize = 0;
    for (let n = 1; n <= partsCount; n += 1) {
      const part = byNumber.get(n);
      if (!part) {
        throw new AppError("VALIDATION_FAILED", {
          upload: fa.errors.uploadIncomplete,
        });
      }
      totalSize += part.sizeBytes;
      ordered.push({ PartNumber: part.partNumber, ETag: part.etag });
    }
    if (totalSize > env.UPLOAD_MAX_SIZE_BYTES) {
      await deleteObject(audioFile.storageKey);
      await scope.audio.deletePending(fileId);
      throw new AppError("AUDIO_TOO_LARGE");
    }
    if (totalSize !== audioFile.sizeBytes) {
      throw new AppError("VALIDATION_FAILED", {
        upload: fa.errors.uploadIncomplete,
      });
    }

    await completeMultipartUpload(
      audioFile.storageKey,
      audioFile.uploadId,
      ordered,
    );

    const tempPath = join(tmpdir(), `classor-probe-${randomUUID()}`);
    let probe;
    try {
      await downloadObjectToFile(audioFile.storageKey, tempPath);
      probe = await probeAudioFile(tempPath);
    } catch (error) {
      await deleteObject(audioFile.storageKey);
      await scope.audio.deletePending(fileId);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "too_long") throw new AppError("AUDIO_TOO_LONG");
      throw new AppError("INVALID_AUDIO");
    } finally {
      await unlink(tempPath).catch(() => undefined);
    }

    const updatedAudio = await scope.audio.markUploaded(fileId, {
      sizeBytes: totalSize,
      durationMs: probe.durationMs,
      mimeType: probe.mimeType,
      checksum: null,
    });
    if (!updatedAudio) {
      // A concurrent complete request won the race; report the stored row.
      const latest = await scope.audio.findById(lectureId, fileId);
      const job = await scope.jobs.findForLecture(lectureId);
      return Response.json(
        {
          audioFileId: fileId,
          durationMs: latest?.durationMs ?? probe.durationMs,
          job: toJobSummary(job),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    await scope.lectures.updateStatus(lectureId, "uploaded", probe.durationMs);
    const job = await scope.jobs.prepareFresh(lectureId);
    const enqueued = await enqueueLectureJob({
      jobId: job.id,
      lectureSessionId: lectureId,
      audioStorageKey: audioFile.storageKey,
    });
    let finalJob = job;
    if (!enqueued.queued) {
      const failed = await updateJob(job.id, {
        status: "failed",
        stage: "failed",
        failureCode: "PROCESSING_UNAVAILABLE",
        failureReason: fa.notes.errors.processingUnavailable,
        finishedAt: new Date(),
        deadLetteredAt: new Date(),
      });
      if (failed) finalJob = failed;
      await scope.lectures.updateStatus(lectureId, "failed", probe.durationMs);
    }

    return Response.json(
      {
        audioFileId: updatedAudio.id,
        durationMs: probe.durationMs,
        job: toJobSummary(finalJob),
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}
