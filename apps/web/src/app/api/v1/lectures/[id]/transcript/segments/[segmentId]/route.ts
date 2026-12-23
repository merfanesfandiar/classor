import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { requireUser, uuidParam } from "@/server/notes/http";

const editSchema = z.object({
  text: z.string().trim().min(1).max(4_000),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; segmentId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, segmentId } = await params;
    const lectureId = uuidParam(id);
    const segId = uuidParam(segmentId);
    const { scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");
    const input = await parseJsonBody(request, editSchema);
    const segment = await scope.transcripts.editSegment(
      lectureId,
      segId,
      input.text,
    );
    if (!segment) throw new AppError("SEGMENT_NOT_FOUND");
    return Response.json(
      {
        segment: {
          id: segment.id,
          segmentIndex: segment.segmentIndex,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.text,
          confidence: segment.confidence,
          edited: segment.edited,
          uncertain: segment.uncertain,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
