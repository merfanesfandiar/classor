import { handleApi } from "@/server/api/handler";
import { authenticateRequest } from "@/server/auth/session";
import { AppError } from "@/server/api/errors";
import { findLectureById, updateLectureStatus } from "@/server/data/lectures";
import { createAudioFile } from "@/server/data/audio";
import { getS3Client, getBucket, randomStorageKey } from "@/server/storage/s3";
import {
  probeAudio,
  extensionFromFilename,
  isAllowedExtension,
} from "@/server/audio/probe";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { fa } from "@/i18n/fa";

const MAX_SIZE_BYTES = 2_000_000_000; // 2 GB

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id: lectureId } = await params;

    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const userId = context.user.id;

    const lecture = await findLectureById(lectureId);
    if (!lecture || lecture.userId !== userId)
      throw new AppError("UNAUTHORIZED");

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED");

    if (file.size > MAX_SIZE_BYTES) throw new AppError("VALIDATION_FAILED");

    const ext = extensionFromFilename(file.name);
    if (!isAllowedExtension(ext)) throw new AppError("VALIDATION_FAILED");

    const buffer = Buffer.from(await file.arrayBuffer());
    let probe: Awaited<ReturnType<typeof probeAudio>>;
    try {
      probe = await probeAudio(buffer);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "corrupt_or_not_audio";
      throw new AppError("VALIDATION_FAILED", {
        file:
          reason === "too_long" ? fa.errors.tooLong : fa.errors.invalidAudio,
      });
    }

    const storageKey = randomStorageKey(lectureId, ext);
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: getBucket(),
        Key: storageKey,
        Body: buffer,
        ContentType: file.type || "audio/mpeg",
      }),
    );

    const audioFile = await createAudioFile(
      lectureId,
      storageKey,
      file.size,
      file.name,
      file.type,
      probe.durationMs,
    );
    await updateLectureStatus(lectureId, "uploaded", probe.durationMs);

    // Trigger processing job
    const processingUrl =
      process.env.PROCESSING_INTERNAL_URL ?? "http://localhost:8001";
    const processingToken = process.env.PROCESSING_INTERNAL_TOKEN ?? "";
    try {
      await fetch(`${processingUrl}/internal/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": processingToken,
        },
        body: JSON.stringify({
          lecture_session_id: lectureId,
          audio_path: storageKey,
        }),
      });
    } catch {
      // Job creation failure is non-fatal; the lecture is uploaded.
    }

    return Response.json(
      { audioFileId: audioFile.id, durationMs: probe.durationMs },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
