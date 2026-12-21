import { z } from "zod";
import { fa } from "@/i18n/fa";
import { noteDocument, type Block, type NoteDocument } from "@/lib/note-schema";

/**
 * Browser-side API helpers for the notes UI. Errors are parsed defensively so
 * a proxy or network failure still yields a calm Persian message, and note
 * documents from the API are validated again before rendering.
 */

export class NotesApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "NotesApiError";
    this.code = code;
  }
}

const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
  }),
});

export async function readApiJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    let code = "INTERNAL";
    let message: string = fa.errors.internal;
    try {
      const parsed = errorBodySchema.safeParse(await response.json());
      if (parsed.success) {
        code = parsed.data.error.code;
        message = parsed.data.error.message;
      }
    } catch {
      // Non-JSON error (proxy, offline): keep the generic message.
    }
    throw new NotesApiError(code, message);
  }
  try {
    const raw: unknown = await response.json();
    return raw;
  } catch {
    throw new NotesApiError("INTERNAL", fa.errors.internal);
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof NotesApiError) return error.message;
  if (error instanceof Error && error.message === "network")
    return fa.errors.offline;
  return fa.errors.internal;
}

const noteSummarySchema = z.object({
  id: z.string(),
  lectureSessionId: z.string(),
  title: z.string(),
  currentVersionId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const versionRecordSchema = z.object({
  id: z.string(),
  noteId: z.string(),
  versionNumber: z.number(),
  document: z.unknown(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

const runSchema = z.object({
  id: z.string(),
  status: z.string(),
  stage: z.string().nullable(),
  progressPercent: z.number(),
  failureReason: z.string().nullable(),
});

const notesStateSchema = z.object({
  note: noteSummarySchema.nullable(),
  version: versionRecordSchema.nullable(),
  document: noteDocument.nullable(),
  latestRun: runSchema.nullable(),
  consentGiven: z.boolean(),
  transcriptReady: z.boolean(),
  hasEdits: z.boolean(),
});

const generateResponseSchema = z.object({
  note: noteSummarySchema,
  version: versionRecordSchema,
  document: noteDocument,
  run: runSchema.nullable(),
  warnings: z.array(z.string()),
  coverageRatio: z.number(),
  addedRatio: z.number(),
});

const sectionResponseSchema = z.object({
  note: noteSummarySchema,
  version: versionRecordSchema,
  document: noteDocument,
  warnings: z.array(z.string()),
});

const editResponseSchema = z.object({
  note: noteSummarySchema,
  version: versionRecordSchema,
  document: noteDocument,
});

const versionDetailSchema = z.object({
  version: versionRecordSchema,
  document: noteDocument,
});

export type NoteSummary = z.infer<typeof noteSummarySchema>;
export type NoteVersionRecord = z.infer<typeof versionRecordSchema>;
export type RunRecord = z.infer<typeof runSchema>;
export type LectureNotesState = z.infer<typeof notesStateSchema>;
export type DetailLevel = "brief" | "standard" | "detailed";

export interface NoteOptions {
  detailLevel: DetailLevel;
  includeAddedExplanations: boolean;
}

export interface GenerateResponse {
  note: NoteSummary;
  version: NoteVersionRecord;
  document: NoteDocument;
  run: RunRecord | null;
  warnings: string[];
  coverageRatio: number;
  addedRatio: number;
}

export interface SectionRegenerateResponse {
  note: NoteSummary;
  version: NoteVersionRecord;
  document: NoteDocument;
  warnings: string[];
}

export interface EditBlockResponse {
  note: NoteSummary;
  version: NoteVersionRecord;
  document: NoteDocument;
}

export interface VersionListResponse {
  currentVersionId: string | null;
  versions: Array<{
    id: string;
    versionNumber: number;
    createdAt: string;
    metadata: Record<string, unknown>;
  }>;
}

export interface VersionDetailResponse {
  version: NoteVersionRecord;
  document: NoteDocument;
}

function parseWith<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new NotesApiError("INTERNAL", fa.errors.internal);
  return parsed.data;
}

/**
 * Fetch the notes state for a lecture. Re-validates the document because the
 * response crosses the network boundary; an invalid payload is an API error.
 */
export async function fetchLectureNotes(
  lectureId: string,
): Promise<LectureNotesState> {
  const response = await fetch(`/api/v1/lectures/${lectureId}/notes`, {
    cache: "no-store",
  });
  return parseWith(notesStateSchema, await readApiJson(response));
}

export function parseGenerateResponse(raw: unknown): GenerateResponse {
  return parseWith(generateResponseSchema, raw);
}

export function parseSectionResponse(raw: unknown): SectionRegenerateResponse {
  return parseWith(sectionResponseSchema, raw);
}

export function parseEditResponse(raw: unknown): EditBlockResponse {
  return parseWith(editResponseSchema, raw);
}

export function parseVersionDetail(raw: unknown): VersionDetailResponse {
  return parseWith(versionDetailSchema, raw);
}

export function parseVersionList(raw: unknown): VersionListResponse {
  return parseWith(
    z.object({
      currentVersionId: z.string().nullable(),
      versions: z.array(
        z.object({
          id: z.string(),
          versionNumber: z.number(),
          createdAt: z.string(),
          metadata: z.record(z.string(), z.unknown()),
        }),
      ),
    }),
    raw,
  );
}

export type EditedBlockPayload = Block;
