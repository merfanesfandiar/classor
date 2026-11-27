import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { createLecture, listLecturesForUser } from "@/server/data/lectures";
import { z } from "zod";

const createLectureSchema = z.object({
  courseId: z.uuid(),
  title: z.string().min(1).max(200),
});

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const lectures = await listLecturesForUser(context.user.id);
    return Response.json(
      { lectures },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const input = await parseJsonBody(request, createLectureSchema);
    const lecture = await createLecture(
      context.user.id,
      input.courseId,
      input.title,
    );
    return Response.json(
      { lecture },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}
