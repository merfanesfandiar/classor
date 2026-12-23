import { handleInternalApi } from "@/server/api/internal-handler";
import { findJobById } from "@/server/data/processing-jobs";
import { markJobComplete } from "@/server/data/processing";
import { getEnv } from "@/env";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  return handleInternalApi(request, async () => {
    const { jobId } = await params;
    const job = await findJobById(jobId);
    if (!job) {
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    }
    const completed = await markJobComplete(
      jobId,
      getEnv().AUDIO_RETENTION_DAYS,
    );
    return Response.json({ job: completed });
  });
}
