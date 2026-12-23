import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";
import { toJobSummary } from "@/server/audio/upload";
import { enqueueLectureJob } from "@/server/processing/client";
import { updateJob } from "@/server/data/processing-jobs";
import { fa } from "@/i18n/fa";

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
    const audio = await scope.audio.findForLecture(lectureId);
    if (!audio) throw new AppError("AUDIO_NOT_FOUND");
    const reset = await scope.jobs.retry(lectureId);
    if (!reset) throw new AppError("JOB_NOT_RETRYABLE");

    const enqueued = await enqueueLectureJob({
      jobId: reset.id,
      lectureSessionId: lectureId,
      audioStorageKey: audio.storageKey,
    });
    if (!enqueued.queued) {
      const failed = await updateJob(reset.id, {
        status: "failed",
        stage: "failed",
        failureCode: "PROCESSING_UNAVAILABLE",
        failureReason: fa.notes.errors.processingUnavailable,
        deadLetteredAt: new Date(),
        finishedAt: new Date(),
      });
      await scope.lectures.updateStatus(
        lectureId,
        "failed",
        lecture.durationMs ?? undefined,
      );
      return Response.json(
        { job: toJobSummary(failed ?? reset) },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(
      { job: toJobSummary(reset) },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
