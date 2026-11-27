import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { findLectureById, deleteLecture } from "@/server/data/lectures";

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
    return Response.json(
      { lecture },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const context = await authenticateRequest(request);
    if (!context) throw new AppError("UNAUTHORIZED");
    const deleted = await deleteLecture(context.user.id, id);
    if (!deleted) throw new AppError("UNAUTHORIZED");
    return Response.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
