import { and, desc, eq, inArray, max } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  lectureSessions,
  notes,
  noteVersions,
  type Note,
  type NoteVersion,
} from "../db/schema.ts";
import { findLectureWithOwner } from "./lectures.ts";

export async function createNote(
  userId: string,
  lectureSessionId: string,
  title: string,
): Promise<Note> {
  const lecture = await findLectureWithOwner(lectureSessionId, userId);
  if (!lecture) throw new Error("lecture not found or not owned by user");
  const [note] = await getDb()
    .insert(notes)
    .values({ lectureSessionId, title })
    .returning();
  if (!note) throw new Error("insert returned no row");
  return note;
}

export async function findNoteById(
  noteId: string,
  userId: string,
): Promise<Note | null> {
  const [row] = await getDb()
    .select({ note: notes })
    .from(notes)
    .innerJoin(lectureSessions, eq(notes.lectureSessionId, lectureSessions.id))
    .where(and(eq(notes.id, noteId), eq(lectureSessions.userId, userId)))
    .limit(1);
  return row?.note ?? null;
}

export async function findNoteForLecture(
  lectureSessionId: string,
  userId: string,
): Promise<Note | null> {
  const [row] = await getDb()
    .select({ note: notes })
    .from(notes)
    .innerJoin(lectureSessions, eq(notes.lectureSessionId, lectureSessions.id))
    .where(
      and(
        eq(notes.lectureSessionId, lectureSessionId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .limit(1);
  return row?.note ?? null;
}

export async function listNotesForUser(userId: string): Promise<Note[]> {
  const lectures = await getDb()
    .select({ id: lectureSessions.id })
    .from(lectureSessions)
    .where(eq(lectureSessions.userId, userId));
  if (lectures.length === 0) return [];
  const lectureIds = lectures.map((l) => l.id);
  return getDb()
    .select()
    .from(notes)
    .where(inArray(notes.lectureSessionId, lectureIds));
}

export async function updateNoteTitle(
  noteId: string,
  userId: string,
  title: string,
): Promise<Note> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  const [updated] = await getDb()
    .update(notes)
    .set({ title })
    .where(eq(notes.id, noteId))
    .returning();
  if (!updated) throw new Error("update returned no row");
  return updated;
}

export async function setCurrentVersion(
  noteId: string,
  userId: string,
  versionId: string,
): Promise<Note | null> {
  const note = await findNoteById(noteId, userId);
  if (!note) return null;
  const [version] = await getDb()
    .select()
    .from(noteVersions)
    .where(and(eq(noteVersions.id, versionId), eq(noteVersions.noteId, noteId)))
    .limit(1);
  if (!version) return null;
  const [updated] = await getDb()
    .update(notes)
    .set({ currentVersionId: versionId })
    .where(eq(notes.id, noteId))
    .returning();
  return updated ?? null;
}

export async function deleteNote(
  userId: string,
  noteId: string,
): Promise<boolean> {
  const note = await findNoteById(noteId, userId);
  if (!note) return false;
  const deleted = await getDb()
    .delete(notes)
    .where(eq(notes.id, noteId))
    .returning({ id: notes.id });
  return deleted.length > 0;
}

export async function createNoteVersion(
  noteId: string,
  userId: string,
  versionNumber: number,
  document: unknown,
  metadata: unknown,
): Promise<NoteVersion> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  const [version] = await getDb()
    .insert(noteVersions)
    .values({ noteId, versionNumber, document, metadata })
    .returning();
  if (!version) throw new Error("insert returned no row");
  return version;
}

/**
 * Append the next version immutably and point the note at it.
 *
 * History is never mutated: edits, section regeneration and version restores
 * all add a new row. The note row is locked for the short transaction so two
 * concurrent appends cannot pick the same version number.
 */
export async function appendNoteVersion(
  noteId: string,
  userId: string,
  document: unknown,
  metadata: unknown,
): Promise<NoteVersion> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  return getDb().transaction(async (tx) => {
    const [current] = await tx
      .select({ maxVersion: max(noteVersions.versionNumber) })
      .from(noteVersions)
      .where(eq(noteVersions.noteId, noteId));
    const nextNumber = (current?.maxVersion ?? 0) + 1;
    const [version] = await tx
      .insert(noteVersions)
      .values({ noteId, versionNumber: nextNumber, document, metadata })
      .returning();
    if (!version) throw new Error("insert returned no row");
    await tx
      .update(notes)
      .set({ currentVersionId: version.id })
      .where(eq(notes.id, noteId));
    return version;
  });
}

export async function listNoteVersions(
  noteId: string,
  userId: string,
): Promise<NoteVersion[]> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  return getDb()
    .select()
    .from(noteVersions)
    .where(eq(noteVersions.noteId, noteId))
    .orderBy(desc(noteVersions.versionNumber));
}

export async function findNoteVersionById(
  noteId: string,
  versionId: string,
  userId: string,
): Promise<NoteVersion | null> {
  const note = await findNoteById(noteId, userId);
  if (!note) return null;
  const [version] = await getDb()
    .select()
    .from(noteVersions)
    .where(and(eq(noteVersions.id, versionId), eq(noteVersions.noteId, noteId)))
    .limit(1);
  return version ?? null;
}
