import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { findLectureById } from "@/server/data/lectures";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const lecture = await findLectureById(id);
    if (!lecture || lecture.userId !== context.user.id)
      throw new AppError("UNAUTHORIZED");

    const processingUrl =
      process.env.PROCESSING_INTERNAL_URL ?? "http://localhost:8001";
    const processingToken = process.env.PROCESSING_INTERNAL_TOKEN ?? "";
    try {
      const res = await fetch(
        `${processingUrl}/internal/jobs/by-lecture/${id}`,
        {
          headers: { "X-Internal-Token": processingToken },
        },
      );
      if (!res.ok) {
        return Response.json(
          { transcript: null },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      const data = (await res.json()) as { transcript: unknown };
      return Response.json(
        { transcript: data.transcript },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      return Response.json(
        { transcript: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
  });
}
