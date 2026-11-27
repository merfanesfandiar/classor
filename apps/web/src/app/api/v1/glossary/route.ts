import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { findCourseById } from "@/server/data/courses";
import {
  listGlossaryForCourse,
  createGlossaryTerm,
  deleteGlossaryTerm,
} from "@/server/data/glossary";
import { z } from "zod";

const createSchema = z.object({
  courseId: z.uuid(),
  canonical: z.string().min(1).max(200),
  misTranscriptions: z.array(z.string().min(1)).default([]),
});

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const { searchParams } = new URL(request.url);
    const courseId = searchParams.get("courseId");
    if (!courseId) throw new AppError("VALIDATION_FAILED");
    const course = await findCourseById(courseId);
    if (!course || course.userId !== context.user.id)
      throw new AppError("UNAUTHORIZED");
    const terms = await listGlossaryForCourse(courseId);
    return Response.json(
      { terms },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const input = await parseJsonBody(request, createSchema);
    const course = await findCourseById(input.courseId);
    if (!course || course.userId !== context.user.id)
      throw new AppError("UNAUTHORIZED");
    const term = await createGlossaryTerm(
      input.courseId,
      input.canonical,
      input.misTranscriptions,
    );
    return Response.json(
      { term },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const { searchParams } = new URL(request.url);
    const termId = searchParams.get("id");
    if (!termId) throw new AppError("VALIDATION_FAILED");
    await deleteGlossaryTerm(termId);
    return Response.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
