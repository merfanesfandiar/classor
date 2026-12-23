import { z } from "zod";
import {
  handleInternalApi,
  parseInternalJson,
} from "@/server/api/internal-handler";
import { markJobFailed } from "@/server/data/processing";
import { findJobById } from "@/server/data/processing-jobs";

const failSchema = z.object({
  code: z.string().min(1).max(64),
  reason: z.string().min(1).max(500),
  detail: z.string().max(4000).nullable().optional(),
  deadLettered: z.boolean().default(false),
});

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
    const body = await parseInternalJson(request, failSchema);
    const failed = await markJobFailed(jobId, {
      code: body.code,
      reason: body.reason,
      detail: body.detail ?? null,
      deadLettered: body.deadLettered,
    });
    return Response.json({ job: failed });
  });
}
