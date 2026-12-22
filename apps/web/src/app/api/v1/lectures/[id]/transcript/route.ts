import { z } from "zod";
import { handleApi } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import { noStore, requireUser, uuidParam } from "@/server/notes/http";

const querySchema = z.enum(["raw", "corrected"]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { scope } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");

    const requested = new URL(request.url).searchParams.get("version");
    const parsed = querySchema.safeParse(requested ?? "corrected");
    if (!parsed.success) throw new AppError("VALIDATION_FAILED");

    const result = await scope.transcripts.find(lectureId, parsed.data);
    if (!result) {
      return noStore({ transcript: null });
    }
    return noStore({
      transcript: {
        id: result.transcript.id,
        version: result.transcript.version,
        segments: result.segments.map((segment) => ({
          id: segment.id,
          segmentIndex: segment.segmentIndex,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.text,
          confidence: segment.confidence,
          edited: segment.edited,
          uncertain: segment.uncertain,
        })),
      },
    });
  });
}
