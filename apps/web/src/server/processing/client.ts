import { z } from "zod";
import { getEnv } from "@/env";
import { AppError } from "@/server/api/errors";
import { block, noteDocument, type NoteDocument } from "@/lib/note-schema";

/**
 * Private HTTP client for the processing service.
 *
 * Only ids, options, transcript segments and validated note documents cross
 * this boundary. The note document returned by the LLM pipeline is validated
 * again with the web app's Zod mirror before anything is stored or rendered:
 * LLM output is untrusted data end to end.
 */

const segmentsSchema = z.array(
  z.object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    text: z.string().min(1),
    confidence: z.number().min(0).max(1).optional(),
    index: z.number().int().min(0).optional(),
  }),
);

export interface ProcessingSegmentInput {
  startMs: number;
  endMs: number;
  text: string;
  confidence?: number | undefined;
  /** Original transcript position; preserved in regenerated sourceRefs. */
  index?: number | undefined;
}

export interface GenerateNoteInput {
  lectureTitle: string;
  transcriptId: string;
  segments: ProcessingSegmentInput[];
  detailLevel: "brief" | "standard" | "detailed";
  includeAddedExplanations: boolean;
  glossary: [string, string[]][];
  userBudgetRemaining?: number | undefined;
}

export interface GeneratedNote {
  document: NoteDocument;
  tokenUsage: { input: number; output: number };
  estimatedCostUsd: number;
  model: string;
  gateway: string;
  promptTemplateVersion: string;
  timingsMs: Record<string, number>;
  warnings: string[];
  coverageRatio: number;
  addedRatio: number;
  freshCalls: number;
  cachedCalls: number;
}

const generatedNoteSchema = z.object({
  document: noteDocument,
  tokenUsage: z.object({
    input: z.number().int().min(0),
    output: z.number().int().min(0),
  }),
  estimatedCostUsd: z.number().min(0),
  model: z.string(),
  gateway: z.string(),
  promptTemplateVersion: z.string(),
  timingsMs: z.record(z.string(), z.number()),
  warnings: z.array(z.string()),
  coverageRatio: z.number().min(0).max(1),
  addedRatio: z.number().min(0).max(1),
  freshCalls: z.number().int().min(0),
  cachedCalls: z.number().int().min(0),
});

export interface RegenerateSectionInput {
  transcriptId: string;
  topicTitle: string;
  topicSummary: string;
  segments: ProcessingSegmentInput[];
  detailLevel: "brief" | "standard" | "detailed";
  includeAddedExplanations: boolean;
  glossary: [string, string[]][];
}

export interface GeneratedSection {
  blocks: z.infer<typeof block>[];
  tokenUsage: { input: number; output: number };
  estimatedCostUsd: number;
  warnings: string[];
  freshCalls: number;
  cachedCalls: number;
}

const generatedSectionSchema = z.object({
  blocks: z.array(block),
  tokenUsage: z.object({
    input: z.number().int().min(0),
    output: z.number().int().min(0),
  }),
  estimatedCostUsd: z.number().min(0),
  warnings: z.array(z.string()),
  freshCalls: z.number().int().min(0),
  cachedCalls: z.number().int().min(0),
});

const errorSchema = z.object({
  detail: z.unknown(),
});

function mapProcessingError(status: number, raw: unknown): AppError {
  const parsed = errorSchema.safeParse(raw);
  let code = "";
  if (parsed.success) {
    const detail = z.object({ code: z.string() }).safeParse(parsed.data.detail);
    if (detail.success) code = detail.data.code;
  }
  if (code === "BUDGET_EXCEEDED") return new AppError("BUDGET_EXCEEDED");
  if (code === "LLM_RATE_LIMITED" || status === 429) {
    return new AppError("LLM_RATE_LIMITED");
  }
  if (status === 503 || status >= 500) {
    return new AppError("LLM_UNAVAILABLE");
  }
  if (status === 422) return new AppError("NOTE_GENERATION_FAILED");
  return new AppError("PROCESSING_UNAVAILABLE");
}

async function callProcessing(path: string, body: unknown): Promise<unknown> {
  const env = getEnv();
  let response: Response;
  try {
    response = await fetch(`${env.PROCESSING_INTERNAL_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Token": env.PROCESSING_INTERNAL_TOKEN,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(240_000),
    });
  } catch {
    throw new AppError("PROCESSING_UNAVAILABLE");
  }
  const raw: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw mapProcessingError(response.status, raw);
  }
  return raw;
}

export async function generateNoteViaProcessing(
  input: GenerateNoteInput,
): Promise<GeneratedNote> {
  const payload = {
    lectureTitle: input.lectureTitle,
    transcriptId: input.transcriptId,
    segments: segmentsSchema.parse(input.segments),
    detailLevel: input.detailLevel,
    includeAddedExplanations: input.includeAddedExplanations,
    glossary: input.glossary,
    ...(input.userBudgetRemaining !== undefined
      ? { userBudgetRemaining: input.userBudgetRemaining }
      : {}),
  };
  const raw = await callProcessing("/internal/notes/generate", payload);
  const parsed = generatedNoteSchema.safeParse(raw);
  if (!parsed.success) {
    // Never surface validation internals (could echo model output).
    throw new AppError("NOTE_GENERATION_FAILED");
  }
  return parsed.data;
}

export interface EnqueueLectureJobInput {
  jobId: string;
  lectureSessionId: string;
  audioStorageKey: string;
}

/**
 * Ask the processing service to enqueue a lecture transcription job. The
 * audio is already durable in MinIO and the job row is durable in Postgres;
 * a failed enqueue is recoverable via the retry endpoint.
 */
export async function enqueueLectureJob(
  input: EnqueueLectureJobInput,
): Promise<{ queued: boolean }> {
  const env = getEnv();
  try {
    const response = await fetch(
      `${env.PROCESSING_INTERNAL_URL}/internal/jobs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": env.PROCESSING_INTERNAL_TOKEN,
        },
        body: JSON.stringify({
          job_id: input.jobId,
          lecture_session_id: input.lectureSessionId,
          audio_storage_key: input.audioStorageKey,
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    return { queued: response.ok };
  } catch {
    return { queued: false };
  }
}

export async function regenerateSectionViaProcessing(
  input: RegenerateSectionInput,
): Promise<GeneratedSection> {
  const payload = {
    transcriptId: input.transcriptId,
    topicTitle: input.topicTitle,
    topicSummary: input.topicSummary,
    segments: segmentsSchema.parse(input.segments),
    detailLevel: input.detailLevel,
    includeAddedExplanations: input.includeAddedExplanations,
    glossary: input.glossary,
  };
  const raw = await callProcessing(
    "/internal/notes/regenerate-section",
    payload,
  );
  const parsed = generatedSectionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError("NOTE_GENERATION_FAILED");
  }
  return parsed.data;
}
