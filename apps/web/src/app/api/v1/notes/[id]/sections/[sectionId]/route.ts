import { z } from "zod";
import { handleApi, parseJsonBody } from "@/server/api/handler";
import { AppError } from "@/server/api/errors";
import {
  acquireExclusiveLock,
  consumeRateLimit,
  releaseExclusiveLock,
} from "@/server/auth/rate-limit";
import {
  loadNoteForOwner,
  noStore,
  requireUser,
  toGlossaryTuples,
  uuidParam,
} from "@/server/notes/http";
import {
  findSection,
  flattenBlocks,
  regenerateSectionDocument,
  selectSectionSegments,
} from "@/server/notes/document";
import { regenerateSectionViaProcessing } from "@/server/processing/client";

const regenerateSchema = z.object({
  confirmOverwriteEdits: z.boolean().default(false),
  detailLevel: z.enum(["brief", "standard", "detailed"]).default("standard"),
  includeAddedExplanations: z.boolean().default(true),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; sectionId: string }> },
): Promise<Response> {
  return handleApi(request, async () => {
    const { id, sectionId } = await params;
    const noteId = uuidParam(id);
    const parsedSection = z.string().min(1).max(200).safeParse(sectionId);
    if (!parsedSection.success) throw new AppError("VALIDATION_FAILED");
    const { userId, scope } = await requireUser(request);
    const input = await parseJsonBody(request, regenerateSchema);
    const loaded = await loadNoteForOwner(scope, noteId);
    const section = findSection(loaded.document.blocks, parsedSection.data);
    if (!section) throw new AppError("SECTION_NOT_FOUND");
    const heading = loaded.document.blocks[section.startIndex];
    if (!heading || heading.type !== "heading") {
      throw new AppError("SECTION_NOT_FOUND");
    }
    const sectionBlocks = loaded.document.blocks.slice(
      section.startIndex,
      section.endIndex,
    );
    const editedInSection = flattenBlocks(sectionBlocks).some(
      (item) => item.editedByUser,
    );
    if (editedInSection && !input.confirmOverwriteEdits) {
      throw new AppError("CONFIRM_OVERWRITE_EDITS");
    }

    const transcript = await scope.transcripts.find(
      loaded.note.lectureSessionId,
      "corrected",
    );
    if (!transcript || transcript.segments.length === 0) {
      throw new AppError("TRANSCRIPT_NOT_READY");
    }
    const selected = selectSectionSegments(
      loaded.document,
      parsedSection.data,
      transcript.segments,
    );
    const selectedWithIndex = selected.map(({ segment, position }) => ({
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
      index: position,
      ...(segment.confidence !== null
        ? { confidence: segment.confidence }
        : {}),
    }));

    const rate = await consumeRateLimit(`notes:section:${userId}`, 60, 60 * 60);
    if (!rate.allowed) throw new AppError("RATE_LIMITED");

    const lockKey = `note-run:${noteId}`;
    const locked = await acquireExclusiveLock(lockKey, 300);
    if (!locked) throw new AppError("RUN_IN_PROGRESS");
    try {
      const active = await scope.runs.findActiveForNote(noteId);
      if (active) throw new AppError("RUN_IN_PROGRESS");
      const lecture = await scope.lectures.findById(
        loaded.note.lectureSessionId,
      );
      if (!lecture) throw new AppError("UNAUTHORIZED");
      const glossaryTerms = await scope.glossary.listForCourse(
        lecture.courseId,
      );
      const generated = await regenerateSectionViaProcessing({
        transcriptId: transcript.transcript.id,
        topicTitle: heading.text,
        topicSummary: "",
        segments: selectedWithIndex,
        detailLevel: input.detailLevel,
        includeAddedExplanations: input.includeAddedExplanations,
        glossary: toGlossaryTuples(glossaryTerms),
      });
      const nextDocument = regenerateSectionDocument(
        loaded.document,
        parsedSection.data,
        generated.blocks,
        input.confirmOverwriteEdits,
      ).document;
      const version = await scope.versions.append(noteId, nextDocument, {
        ...nextDocument.metadata,
        operation: "section_regeneration",
        quality: { warnings: generated.warnings },
      });
      await scope.usage.create(
        "section_regeneration",
        nextDocument.metadata.model,
        nextDocument.metadata.gateway,
        generated.tokenUsage.input,
        generated.tokenUsage.output,
        generated.estimatedCostUsd,
      );
      const refreshedNote = await scope.notes.findById(noteId);
      return noStore({
        note: refreshedNote ?? loaded.note,
        version,
        document: nextDocument,
        warnings: generated.warnings,
      });
    } finally {
      await releaseExclusiveLock(lockKey);
    }
  });
}
