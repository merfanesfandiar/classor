import { handleApi } from "@/server/api/handler";
import { requireUser, noStore, uuidParam } from "@/server/notes/http";
import { AppError } from "@/server/api/errors";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const note = await scope.notes.findById(noteId);
    if (!note) throw new AppError("UNAUTHORIZED");
    const versions = await scope.versions.list(noteId);
    return noStore({
      currentVersionId: note.currentVersionId,
      versions: versions.map((version) => ({
        id: version.id,
        versionNumber: version.versionNumber,
        createdAt: version.createdAt,
        metadata: version.metadata,
      })),
    });
  });
}
