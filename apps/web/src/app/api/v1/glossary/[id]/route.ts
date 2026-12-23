import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { isUniqueViolation } from "../route";

const updateSchema = z.object({
  canonical: z.string().trim().min(1).max(200),
  misTranscriptions: z
    .array(z.string().trim().min(1).max(200))
    .max(50)
    .default([]),
});

function cleanMis(items: string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))].slice(
    0,
    50,
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const termId = uuidParam(id);
    const { scope } = await requireUser(request);
    const input = await parseJsonBody(request, updateSchema);
    try {
      const term = await scope.glossary.update(
        termId,
        input.canonical,
        cleanMis(input.misTranscriptions),
      );
      if (!term) throw new AppError("UNAUTHORIZED");
      return Response.json(
        { term },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isUniqueViolation(error)) throw new AppError("GLOSSARY_TERM_EXISTS");
      throw error;
    }
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const termId = uuidParam(id);
    const { scope } = await requireUser(request);
    const deleted = await scope.glossary.delete(termId);
    if (!deleted) throw new AppError("UNAUTHORIZED");
    return Response.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
