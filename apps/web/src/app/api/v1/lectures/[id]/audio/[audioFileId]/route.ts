import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { abortMultipartUpload } from "@/server/storage/s3";

type RouteContext = {
  params: Promise<{ id: string; audioFileId: string }>;
};

export async function DELETE(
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
    const pending = await scope.audio.findPendingById(lectureId, fileId);
    if (!pending) throw new AppError("UPLOAD_NOT_FOUND");
    if (pending.uploadId) {
      await abortMultipartUpload(pending.storageKey, pending.uploadId);
    }
    const deleted = await scope.audio.deletePending(fileId);
    if (!deleted) throw new AppError("UPLOAD_NOT_FOUND");
    return Response.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
