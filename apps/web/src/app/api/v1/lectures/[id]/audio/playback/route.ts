import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { getEnv } from "@/env";
import { getSignedAudioUrl } from "@/server/storage/s3";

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
    const requestedId = new URL(request.url).searchParams.get("audioFileId");
    const audioFile = await scope.audio.findForLecture(
      lectureId,
      requestedId ? uuidParam(requestedId) : undefined,
    );
    if (!audioFile) throw new AppError("AUDIO_NOT_FOUND");
    if (lecture.audioDeletedAt !== null) throw new AppError("AUDIO_NOT_FOUND");
    const url = await getSignedAudioUrl(audioFile.storageKey);
    return Response.json(
      { url, expiresInSeconds: getEnv().AUDIO_URL_TTL_SECONDS },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
