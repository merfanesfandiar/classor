import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { consumeRateLimit } from "@/server/auth/rate-limit";
import { requireUser, uuidParam } from "@/server/notes/http";
import { getEnv } from "@/env";
import {
  abortMultipartUpload,
  createMultipartUpload,
  listUploadedParts,
  randomStorageKey,
} from "@/server/storage/s3";
import {
  cleanOriginalFilename,
  extensionOf,
  isAllowedAudioExtension,
  partsCountFor,
  toAudioSummary,
} from "@/server/audio/upload";

const createUploadSchema = z.object({
  filename: z.string().min(1).max(400),
  sizeBytes: z.number().int().positive(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");

    const files = await scope.audio.listForLecture(lectureId);
    const uploaded = files.find((file) => file.status === "uploaded") ?? null;
    const pendingRow = await scope.audio.latestPending(lectureId);
    let pending = null;
    if (pendingRow && pendingRow.uploadId) {
      let uploadedParts: number[] = [];
      try {
        const parts = await listUploadedParts(
          pendingRow.storageKey,
          pendingRow.uploadId,
        );
        uploadedParts = parts
          .map((part) => part.partNumber)
          .sort((a, b) => a - b);
      } catch {
        // MinIO may have expired the multipart state; the client starts over.
        uploadedParts = [];
      }
      pending = {
        audioFileId: pendingRow.id,
        originalFilename: pendingRow.originalFilename,
        sizeBytes: pendingRow.sizeBytes,
        partSizeBytes: pendingRow.partSizeBytes,
        partsCount: pendingRow.partsCount,
        uploadedParts,
      };
    }

    const job = await scope.jobs.findForLecture(lectureId);
    return Response.json(
      {
        audio: uploaded ? toAudioSummary(uploaded) : null,
        pending,
        job: job
          ? {
              id: job.id,
              status: job.status,
              stage: job.stage,
              progressPercent: job.progressPercent,
              attemptCount: job.attemptCount,
              maxAttempts: job.maxAttempts,
              failureCode: job.failureCode,
              failureReason: job.failureReason,
              deadLettered: job.deadLetteredAt !== null,
              updatedAt: job.updatedAt,
            }
          : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { userId, scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");

    const input = await parseJsonBody(request, createUploadSchema);
    const env = getEnv();
    const filename = cleanOriginalFilename(input.filename);
    const extension = extensionOf(filename);
    if (!isAllowedAudioExtension(extension)) {
      throw new AppError("INVALID_AUDIO");
    }
    if (input.sizeBytes > env.UPLOAD_MAX_SIZE_BYTES) {
      throw new AppError("AUDIO_TOO_LARGE");
    }
    const partsCount = partsCountFor(
      input.sizeBytes,
      env.UPLOAD_PART_SIZE_BYTES,
    );
    if (partsCount < 1 || partsCount > 10_000) {
      throw new AppError("AUDIO_TOO_LARGE");
    }

    const existingUploaded = await scope.audio.findForLecture(lectureId);
    if (existingUploaded) throw new AppError("AUDIO_ALREADY_UPLOADED");

    const rateLimit = await consumeRateLimit(
      `upload-intent:${userId}`,
      env.UPLOAD_RATE_LIMIT_PER_HOUR,
      60 * 60,
    );
    if (!rateLimit.allowed) throw new AppError("RATE_LIMITED");
    const pendingCount = await scope.audio.countPending();
    if (pendingCount >= env.UPLOAD_MAX_CONCURRENT) {
      throw new AppError("UPLOAD_LIMIT_REACHED");
    }

    const storageKey = randomStorageKey(lectureId, extension);
    const uploadId = await createMultipartUpload(
      storageKey,
      "application/octet-stream",
    );
    let audioFile;
    try {
      audioFile = await scope.audio.createPending({
        lectureSessionId: lectureId,
        storageKey,
        originalFilename: filename,
        mimeType: "application/octet-stream",
        sizeBytes: input.sizeBytes,
        uploadId,
        partSizeBytes: env.UPLOAD_PART_SIZE_BYTES,
        partsCount,
      });
    } catch (error) {
      await abortMultipartUpload(storageKey, uploadId);
      throw error;
    }
    if (!audioFile) {
      await abortMultipartUpload(storageKey, uploadId);
      throw new AppError("UNAUTHORIZED");
    }

    return Response.json(
      {
        upload: {
          audioFileId: audioFile.id,
          partSizeBytes: audioFile.partSizeBytes,
          partsCount: audioFile.partsCount,
        },
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}
