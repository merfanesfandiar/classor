import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { noStore, requireUser, uuidParam } from "@/server/notes/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; runId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, runId } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const note = await scope.notes.findById(noteId);
    if (!note) throw new AppError("UNAUTHORIZED");
    const run = await scope.runs.findById(uuidParam(runId));
    if (!run || run.noteId !== noteId) throw new AppError("UNAUTHORIZED");
    return noStore({ run });
  });
}
