import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { createCourse, listCoursesForUser } from "@/server/data/courses";
import { z } from "zod";

const createCourseSchema = z.object({ title: z.string().min(1).max(200) });

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const courses = await listCoursesForUser(context.user.id);
    return Response.json(
      { courses },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const input = await parseJsonBody(request, createCourseSchema);
    const course = await createCourse(context.user.id, input.title);
    return Response.json(
      { course },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}
