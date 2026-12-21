import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import {
  loadNoteForOwner,
  noStore,
  requireUser,
  uuidParam,
} from "@/server/notes/http";
import { editBlockDocument } from "@/server/notes/document";
import { AppError } from "@/server/api/errors";

const editSchema = z.object({ block: z.unknown() });

const blockIdSchema = z.string().min(1).max(200);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; blockId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, blockId } = await params;
    const noteId = uuidParam(id);
    const parsedId = blockIdSchema.safeParse(blockId);
    if (!parsedId.success) throw new AppError("VALIDATION_FAILED");
    const { scope } = await requireUser(request);
    const input = await parseJsonBody(request, editSchema);
    const loaded = await loadNoteForOwner(scope, noteId);
    const document = editBlockDocument(
      loaded.document,
      parsedId.data,
      input.block,
    );
    const version = await scope.versions.append(noteId, document, {
      ...document.metadata,
      operation: "block_edit",
    });
    const refreshedNote = await scope.notes.findById(noteId);
    return noStore({
      note: refreshedNote ?? loaded.note,
      version,
      document,
    });
  });
}
