import { z } from "zod";
import { noteDocument, type NoteDocument } from "@/lib/note-schema";
import { AppError } from "@/server/api/errors";
import { authenticateRequest } from "@/server/auth/session";
import { forUser } from "@/server/data/scope";
import type {
  GlossaryTerm,
  Note,
  NoteVersion,
  TranscriptWithSegments,
} from "@/server/data/transcripts";
import type { ProcessingSegmentInput } from "@/server/processing/client";
import { flattenBlocks } from "@/server/notes/document";

export type UserScope = ReturnType<typeof forUser>;

export interface AuthedUser {
  userId: string;
  scope: UserScope;
  consentGiven: boolean;
}

export async function requireUser(request: Request): Promise<AuthedUser> {
  const context = await authenticateRequest(request);
  if (!context) throw new AppError("UNAUTHORIZED");
  return {
    userId: context.user.id,
    scope: forUser(context.user.id),
    consentGiven: context.user.notesConsentAt !== null,
  };
}

export function uuidParam(value: string): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new AppError("VALIDATION_FAILED");
  return parsed.data;
}

export function noStore(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function documentHasEdits(document: NoteDocument): boolean {
  return flattenBlocks(document.blocks).some((item) => item.editedByUser);
}

export function parseStoredDocument(version: NoteVersion): NoteDocument {
  const parsed = noteDocument.safeParse(version.document);
  if (!parsed.success) {
    // Stored documents are validated before insert; reaching here means an
    // invariant broke. Never echo validation details that could include notes.
    throw new AppError("NOTE_NOT_READY");
  }
  return parsed.data;
}

export interface LoadedNote {
  note: Note;
  version: NoteVersion;
  document: NoteDocument;
}

export async function loadNoteForOwner(
  scope: UserScope,
  noteId: string,
): Promise<LoadedNote> {
  const note = await scope.notes.findById(noteId);
  if (!note) throw new AppError("UNAUTHORIZED");
  if (!note.currentVersionId) throw new AppError("NOTE_NOT_READY");
  const version = await scope.versions.findById(noteId, note.currentVersionId);
  if (!version) throw new AppError("NOTE_NOT_READY");
  return { note, version, document: parseStoredDocument(version) };
}

export function toProcessingSegments(
  transcript: TranscriptWithSegments,
): ProcessingSegmentInput[] {
  return transcript.segments.map((segment, position) => ({
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text,
    index: position,
    ...(segment.confidence !== null ? { confidence: segment.confidence } : {}),
  }));
}

export function toGlossaryTuples(terms: GlossaryTerm[]): [string, string[]][] {
  return terms.map((term) => {
    const raw: unknown = term.misTranscriptions;
    const mis = Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === "string")
      : [];
    return [term.canonical, mis];
  });
}
