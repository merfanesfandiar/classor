import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";

const createSchema = z.object({
  courseId: z.uuid(),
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

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "23505") return true;
  if ("cause" in error) return isUniqueViolation(error.cause);
  return false;
}

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const { scope } = await requireUser(request);
    const { searchParams } = new URL(request.url);
    const courseIdRaw = searchParams.get("courseId");
    if (!courseIdRaw) throw new AppError("VALIDATION_FAILED");
    const courseId = uuidParam(courseIdRaw);
    const course = await scope.courses.findById(courseId);
    if (!course) throw new AppError("UNAUTHORIZED");
    const terms = await scope.glossary.listForCourse(courseId);
    return Response.json(
      { terms },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const { scope } = await requireUser(request);
    const input = await parseJsonBody(request, createSchema);
    try {
      const term = await scope.glossary.create(
        input.courseId,
        input.canonical,
        cleanMis(input.misTranscriptions),
      );
      if (!term) throw new AppError("UNAUTHORIZED");
      return Response.json(
        { term },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isUniqueViolation(error)) throw new AppError("GLOSSARY_TERM_EXISTS");
      throw error;
    }
  });
}
