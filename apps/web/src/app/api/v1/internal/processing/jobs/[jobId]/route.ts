import { z } from "zod";
import {
  handleInternalApi,
  parseInternalJson,
} from "@/server/api/internal-handler";
import { findJobBundle } from "@/server/data/processing";
import {
  ACTIVE_JOB_STATUSES,
  canAdvanceJobStatus,
  claimJob,
  findJobById,
  updateJob,
} from "@/server/data/processing-jobs";
import {
  replaceTranscriptVersion,
  validateSegmentTimeline,
} from "@/server/data/transcripts";
import { getSignedInternalAudioUrl } from "@/server/storage/s3";

const claimSchema = z.object({ workerId: z.string().min(1).max(200) });

const patchSchema = z.object({
  status: z.enum(["preparing", "transcribing", "correcting"]).optional(),
  stage: z.string().min(1).max(64).nullable().optional(),
  progressPercent: z.number().int().min(0).max(100).optional(),
  checkpoint: z.unknown().optional(),
  failureCode: z.string().max(64).nullable().optional(),
  failureReason: z.string().max(500).nullable().optional(),
  failureDetail: z.string().max(4000).nullable().optional(),
  deadLettered: z.boolean().optional(),
});

const transcriptSchema = z.object({
  language: z.string().min(2).max(16).default("fa"),
  segments: z
    .array(
      z.object({
        startMs: z.number().int().min(0),
        endMs: z.number().int().min(0),
        text: z.string().min(1).max(40_000),
        confidence: z.number().min(0).max(1).nullable().optional(),
        edited: z.boolean().optional(),
        uncertain: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20_000),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  return handleInternalApi(request, async () => {
    const { jobId } = await params;
    const job = await findJobById(jobId);
    if (!job)
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    return Response.json({ job });
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  return handleInternalApi(request, async () => {
    const { jobId } = await params;
    const body = await parseInternalJson(request, claimSchema);
    const claimed = await claimJob(jobId, body.workerId);
    if (!claimed) {
      const current = await findJobById(jobId);
      return Response.json(
        { error: { code: "NOT_CLAIMABLE" }, job: current },
        { status: 409 },
      );
    }
    const bundle = await findJobBundle(jobId);
    if (!bundle) {
      await updateJob(jobId, {
        status: "failed",
        stage: "failed",
        failureCode: "AUDIO_MISSING",
        failureReason: "فایل صوتی این جلسه پیدا نشد. دوباره بارگذاری کن.",
        failureDetail: "no uploaded audio row",
      });
      return Response.json(
        { error: { code: "AUDIO_MISSING" } },
        { status: 409 },
      );
    }
    const audioUrl = await getSignedInternalAudioUrl(bundle.audio.storageKey);
    return Response.json({
      job: bundle.job,
      lecture: bundle.lecture,
      audio: {
        id: bundle.audio.id,
        mimeType: bundle.audio.mimeType,
        durationMs: bundle.audio.durationMs,
        sizeBytes: bundle.audio.sizeBytes,
      },
      audioUrl,
      glossary: bundle.glossary.map((term) => [
        term.canonical,
        term.misTranscriptions,
      ]),
    });
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  return handleInternalApi(request, async () => {
    const { jobId } = await params;
    const current = await findJobById(jobId);
    if (!current) {
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    }
    if (current.status === "cancelled" || current.cancelRequestedAt !== null) {
      return Response.json(
        { error: { code: "CANCELLED" }, job: current },
        { status: 409 },
      );
    }
    const body = await parseInternalJson(request, patchSchema);
    if (
      body.status !== undefined &&
      !canAdvanceJobStatus(current.status, body.status)
    ) {
      return Response.json(
        { error: { code: "INVALID_TRANSITION" }, job: current },
        { status: 409 },
      );
    }
    const job = await updateJob(jobId, {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.stage !== undefined ? { stage: body.stage } : {}),
      ...(body.progressPercent !== undefined
        ? { progressPercent: body.progressPercent }
        : {}),
      ...(body.checkpoint !== undefined ? { checkpoint: body.checkpoint } : {}),
      ...(body.failureCode !== undefined
        ? { failureCode: body.failureCode }
        : {}),
      ...(body.failureReason !== undefined
        ? { failureReason: body.failureReason }
        : {}),
      ...(body.failureDetail !== undefined
        ? { failureDetail: body.failureDetail }
        : {}),
      ...(body.deadLettered !== undefined
        ? { deadLetteredAt: body.deadLettered ? new Date() : null }
        : {}),
    });
    if (!job)
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    return Response.json({ job });
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  return handleInternalApi(request, async () => {
    const { jobId } = await params;
    const job = await findJobById(jobId);
    if (!job)
      return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    if (
      job.status === "cancelled" ||
      job.cancelRequestedAt !== null ||
      !ACTIVE_JOB_STATUSES.includes(
        job.status as (typeof ACTIVE_JOB_STATUSES)[number],
      ) ||
      job.status === "uploaded"
    ) {
      return Response.json(
        { error: { code: "CANCELLED" }, job },
        { status: 409 },
      );
    }
    const url = new URL(request.url);
    const version = url.searchParams.get("version");
    if (version !== "raw" && version !== "corrected") {
      return Response.json(
        { error: { code: "VALIDATION_FAILED" } },
        { status: 400 },
      );
    }
    const body = await parseInternalJson(request, transcriptSchema);
    const segments = body.segments.map((segment) => ({
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
      confidence: segment.confidence ?? null,
      edited: segment.edited ?? false,
      uncertain: segment.uncertain ?? false,
    }));
    if (!validateSegmentTimeline(segments)) {
      return Response.json(
        { error: { code: "VALIDATION_FAILED" } },
        { status: 400 },
      );
    }
    const stored = await replaceTranscriptVersion(
      job.lectureSessionId,
      version,
      body.language,
      segments,
    );
    return Response.json({
      transcriptId: stored.transcript.id,
      segments: stored.segments.length,
    });
  });
}
