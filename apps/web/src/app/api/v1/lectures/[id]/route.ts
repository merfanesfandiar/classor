import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { deleteLecture } from "@/server/data/lectures";
import { deleteObject } from "@/server/storage/s3";
import { toAudioSummary, toJobSummary } from "@/server/audio/upload";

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
    const [audio, job] = await Promise.all([
      scope.audio.findForLecture(lectureId),
      scope.jobs.findForLecture(lectureId),
    ]);
    return Response.json(
      {
        lecture,
        audio: audio ? toAudioSummary(audio) : null,
        job: toJobSummary(job),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { userId, scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");
    const audioFiles = await scope.audio.listForLecture(lectureId);
    const deleted = await deleteLecture(userId, lectureId);
    if (!deleted) throw new AppError("UNAUTHORIZED");
    await Promise.all(audioFiles.map((file) => deleteObject(file.storageKey)));
    return Response.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
