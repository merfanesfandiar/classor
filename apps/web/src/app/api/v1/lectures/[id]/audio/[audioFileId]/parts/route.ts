import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { listUploadedParts, signUploadPart } from "@/server/storage/s3";

const partsSchema = z.object({
  partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(500),
});

type RouteContext = {
  params: Promise<{ id: string; audioFileId: string }>;
};

async function loadPending(
  request: Request,
  context: RouteContext,
): Promise<{
  audioFile: NonNullable<
    Awaited<
      ReturnType<
        Awaited<
          ReturnType<typeof requireUser>
        >["scope"]["audio"]["findPendingById"]
      >
    >
  >;
}> {
  const { id, audioFileId } = await context.params;
  const lectureId = uuidParam(id);
  const fileId = uuidParam(audioFileId);
  const { scope } = await requireUser(request);
  const lecture = await scope.lectures.findById(lectureId);
  if (!lecture) throw new AppError("UNAUTHORIZED");
  const audioFile = await scope.audio.findPendingById(lectureId, fileId);
  if (!audioFile) throw new AppError("UPLOAD_NOT_FOUND");
  return { audioFile };
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  return handleApi(request, async () => {
    const { audioFile } = await loadPending(request, context);
    if (!audioFile.uploadId) throw new AppError("UPLOAD_NOT_FOUND");
    const parts = await listUploadedParts(
      audioFile.storageKey,
      audioFile.uploadId,
    );
    const uploadedPartNumbers = parts
      .map((part) => part.partNumber)
      .sort((a, b) => a - b);
    const uploadedSet = new Set(uploadedPartNumbers);
    const partsCount = audioFile.partsCount ?? 0;
    const missingPartNumbers: number[] = [];
    for (let n = 1; n <= partsCount; n += 1) {
      if (!uploadedSet.has(n)) missingPartNumbers.push(n);
    }
    return Response.json(
      {
        audioFileId: audioFile.id,
        partSizeBytes: audioFile.partSizeBytes,
        partsCount: audioFile.partsCount,
        uploadedPartNumbers,
        missingPartNumbers,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  return handleApi(request, async () => {
    const { audioFile } = await loadPending(request, context);
    if (!audioFile.uploadId) throw new AppError("UPLOAD_NOT_FOUND");
    const input = await parseJsonBody(request, partsSchema);
    const partsCount = audioFile.partsCount ?? 0;
    const unique = [...new Set(input.partNumbers)].sort((a, b) => a - b);
    if (unique.some((n) => n < 1 || n > partsCount)) {
      throw new AppError("VALIDATION_FAILED");
    }
    const signed = await Promise.all(
      unique.map(async (partNumber) => ({
        partNumber,
        url: await signUploadPart(
          audioFile.storageKey,
          audioFile.uploadId ?? "",
          partNumber,
        ),
      })),
    );
    return Response.json(
      {
        parts: signed,
        partSizeBytes: audioFile.partSizeBytes,
        partsCount: audioFile.partsCount,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
