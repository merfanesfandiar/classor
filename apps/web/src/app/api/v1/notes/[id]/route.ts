import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import {
  documentHasEdits,
  loadNoteForOwner,
  noStore,
  requireUser,
  uuidParam,
} from "@/server/notes/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const loaded = await loadNoteForOwner(scope, noteId);
    const latestRun = await scope.runs.findLatestForNote(noteId);
    return noStore({
      note: loaded.note,
      version: loaded.version,
      document: loaded.document,
      latestRun,
      hasEdits: documentHasEdits(loaded.document),
    });
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const deleted = await scope.notes.delete(noteId);
    if (!deleted) throw new AppError("UNAUTHORIZED");
    return noStore({ deleted: true });
  });
}
