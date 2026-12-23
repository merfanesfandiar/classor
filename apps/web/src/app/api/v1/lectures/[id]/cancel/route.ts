import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { toJobSummary } from "@/server/audio/upload";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");
    const cancelled = await scope.jobs.cancel(lectureId);
    if (!cancelled) {
      const existing = await scope.jobs.findForLecture(lectureId);
      if (existing?.status === "cancelled") {
        return Response.json(
          { job: toJobSummary(existing) },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      throw new AppError("JOB_NOT_RETRYABLE");
    }
    return Response.json(
      { job: toJobSummary(cancelled) },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
