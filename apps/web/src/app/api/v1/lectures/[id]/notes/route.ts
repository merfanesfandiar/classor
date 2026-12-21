import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import {
  acquireExclusiveLock,
  consumeRateLimit,
  releaseExclusiveLock,
} from "@/server/auth/rate-limit";
import { getEnv } from "@/env";
import { noteDocument } from "@/lib/note-schema";
import {
  documentHasEdits,
  noStore,
  parseStoredDocument,
  requireUser,
  toGlossaryTuples,
  toProcessingSegments,
  uuidParam,
} from "@/server/notes/http";
import { generateNoteViaProcessing } from "@/server/processing/client";

const generateSchema = z.object({
  detailLevel: z.enum(["brief", "standard", "detailed"]).default("standard"),
  includeAddedExplanations: z.boolean().default(true),
  privacyConsent: z.boolean().optional(),
  confirmOverwriteEdits: z.boolean().default(false),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { scope, consentGiven } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");

    const transcript = await scope.transcripts.find(lectureId, "corrected");
    const transcriptReady = (transcript?.segments.length ?? 0) > 0;
    const note = await scope.notes.findForLecture(lectureId);
    if (!note) {
      return noStore({
        note: null,
        version: null,
        document: null,
        latestRun: null,
        consentGiven,
        transcriptReady,
        hasEdits: false,
      });
    }
    let version = null;
    let document = null;
    let hasEdits = false;
    if (note.currentVersionId) {
      const stored = await scope.versions.findById(
        note.id,
        note.currentVersionId,
      );
      if (stored) {
        version = stored;
        const parsed = noteDocument.safeParse(stored.document);
        if (parsed.success) {
          document = parsed.data;
          hasEdits = documentHasEdits(parsed.data);
        }
      }
    }
    const latestRun = await scope.runs.findLatestForNote(note.id);
    return noStore({
      note,
      version,
      document,
      latestRun,
      consentGiven,
      transcriptReady,
      hasEdits,
    });
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(request, async (ctx) => {
    const { id } = await params;
    const lectureId = uuidParam(id);
    const { userId, scope, consentGiven } = await requireUser(request);
    const lecture = await scope.lectures.findById(lectureId);
    if (!lecture) throw new AppError("UNAUTHORIZED");
    const input = await parseJsonBody(request, generateSchema);

    if (!consentGiven && input.privacyConsent !== true) {
      throw new AppError("CONSENT_REQUIRED");
    }
    const transcript = await scope.transcripts.find(lectureId, "corrected");
    if (!transcript || transcript.segments.length === 0) {
      throw new AppError("TRANSCRIPT_NOT_READY");
    }

    let note = await scope.notes.findForLecture(lectureId);
    if (note?.currentVersionId) {
      const currentVersion = await scope.versions.findById(
        note.id,
        note.currentVersionId,
      );
      if (currentVersion) {
        const currentDoc = parseStoredDocument(currentVersion);
        if (documentHasEdits(currentDoc) && !input.confirmOverwriteEdits) {
          throw new AppError("CONFIRM_OVERWRITE_EDITS");
        }
      }
    }
    if (!note) {
      note = await scope.notes.create(lectureId, lecture.title);
    }

    const rate = await consumeRateLimit(
      `notes:generate:${userId}`,
      20,
      60 * 60,
    );
    if (!rate.allowed) throw new AppError("RATE_LIMITED");

    const lockKey = `note-run:${note.id}`;
    const locked = await acquireExclusiveLock(lockKey, 300);
    if (!locked) throw new AppError("RUN_IN_PROGRESS");

    try {
      const active = await scope.runs.findActiveForNote(note.id);
      if (active) throw new AppError("RUN_IN_PROGRESS");

      const budget = getEnv().LLM_TOKEN_BUDGET_PER_USER;
      let userBudgetRemaining: number | undefined;
      if (budget > 0) {
        const totals = await scope.usage.sumTokens();
        const remaining = budget - totals.totalTokens;
        if (remaining <= 0) throw new AppError("BUDGET_EXCEEDED");
        userBudgetRemaining = remaining;
      }

      if (!consentGiven) await scope.consent.record(new Date());

      const run = await scope.runs.create(note.id);
      await scope.runs.update(run.id, {
        status: "running",
        stage: "running",
        progressPercent: 10,
        startedAt: new Date(),
      });

      try {
        const glossaryTerms = await scope.glossary.listForCourse(
          lecture.courseId,
        );
        const generated = await generateNoteViaProcessing({
          lectureTitle: lecture.title,
          transcriptId: transcript.transcript.id,
          segments: toProcessingSegments(transcript),
          detailLevel: input.detailLevel,
          includeAddedExplanations: input.includeAddedExplanations,
          glossary: toGlossaryTuples(glossaryTerms),
          userBudgetRemaining,
        });
        const version = await scope.versions.append(
          note.id,
          generated.document,
          {
            ...generated.document.metadata,
            operation: "generation",
            quality: {
              warnings: generated.warnings,
              coverageRatio: generated.coverageRatio,
              addedRatio: generated.addedRatio,
            },
          },
        );
        await scope.runs.update(run.id, {
          status: "succeeded",
          stage: "done",
          progressPercent: 100,
          failureReason: null,
          finishedAt: new Date(),
        });
        await scope.usage.create(
          "note_generation",
          generated.model,
          generated.gateway,
          generated.tokenUsage.input,
          generated.tokenUsage.output,
          generated.estimatedCostUsd,
        );
        ctx.log.info(
          {
            lectureId,
            noteId: note.id,
            runId: run.id,
            versionNumber: version.versionNumber,
            freshCalls: generated.freshCalls,
            cachedCalls: generated.cachedCalls,
            tokens: generated.tokenUsage.input + generated.tokenUsage.output,
          },
          "notes generated",
        );
        const refreshedNote = await scope.notes.findById(note.id);
        return noStore(
          {
            note: refreshedNote,
            version,
            document: generated.document,
            run: await scope.runs.findById(run.id),
            warnings: generated.warnings,
            coverageRatio: generated.coverageRatio,
            addedRatio: generated.addedRatio,
            tokenUsage: generated.tokenUsage,
            estimatedCostUsd: generated.estimatedCostUsd,
          },
          201,
        );
      } catch (error) {
        const code = error instanceof AppError ? error.code : "INTERNAL";
        await scope.runs.update(run.id, {
          status: "failed",
          stage: "failed",
          failureReason: code,
          finishedAt: new Date(),
        });
        throw error;
      }
    } finally {
      await releaseExclusiveLock(lockKey);
    }
  });
}
