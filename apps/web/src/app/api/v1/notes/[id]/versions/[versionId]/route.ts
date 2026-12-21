import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import {
  loadNoteForOwner,
  noStore,
  parseStoredDocument,
  requireUser,
  uuidParam,
} from "@/server/notes/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, versionId } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const note = await scope.notes.findById(noteId);
    if (!note) throw new AppError("UNAUTHORIZED");
    const version = await scope.versions.findById(noteId, uuidParam(versionId));
    if (!version) throw new AppError("UNAUTHORIZED");
    return noStore({ version, document: parseStoredDocument(version) });
  });
}

/** Restore an old version by appending it as a brand-new version. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, versionId } = await params;
    const noteId = uuidParam(id);
    const { scope } = await requireUser(request);
    const loaded = await loadNoteForOwner(scope, noteId);
    const source = await scope.versions.findById(noteId, uuidParam(versionId));
    if (!source) throw new AppError("UNAUTHORIZED");
    const document = parseStoredDocument(source);
    const version = await scope.versions.append(noteId, document, {
      ...document.metadata,
      operation: "restore",
    });
    const refreshedNote = await scope.notes.findById(noteId);
    return noStore({
      note: refreshedNote ?? loaded.note,
      version,
      document,
      restoredFromVersionId: source.id,
    });
  });
}
