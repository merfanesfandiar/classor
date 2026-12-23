import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  lectureSessions,
  noteGenerationRuns,
  notes,
  type NoteGenerationRun,
} from "../db/schema.ts";
import { findNoteById } from "./notes.ts";

export type RunUpdate = Partial<{
  status: string;
  stage: string | null;
  progressPercent: number;
  failureReason: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}>;

export async function createGenerationRun(
  noteId: string,
  userId: string,
): Promise<NoteGenerationRun> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  const [run] = await getDb()
    .insert(noteGenerationRuns)
    .values({ noteId })
    .returning();
  if (!run) throw new Error("insert returned no row");
  return run;
}

export async function findRunById(
  runId: string,
  userId: string,
): Promise<NoteGenerationRun | null> {
  const [row] = await getDb()
    .select({ run: noteGenerationRuns })
    .from(noteGenerationRuns)
    .innerJoin(notes, eq(noteGenerationRuns.noteId, notes.id))
    .innerJoin(lectureSessions, eq(notes.lectureSessionId, lectureSessions.id))
    .where(
      and(eq(noteGenerationRuns.id, runId), eq(lectureSessions.userId, userId)),
    )
    .limit(1);
  return row?.run ?? null;
}

export async function findActiveRunForNote(
  noteId: string,
  userId: string,
): Promise<NoteGenerationRun | null> {
  const note = await findNoteById(noteId, userId);
  if (!note) return null;
  const [run] = await getDb()
    .select()
    .from(noteGenerationRuns)
    .where(
      and(
        eq(noteGenerationRuns.noteId, noteId),
        inArray(noteGenerationRuns.status, ["queued", "running"]),
      ),
    )
    .orderBy(desc(noteGenerationRuns.createdAt))
    .limit(1);
  return run ?? null;
}

export async function findLatestRunForNote(
  noteId: string,
  userId: string,
): Promise<NoteGenerationRun | null> {
  const note = await findNoteById(noteId, userId);
  if (!note) return null;
  const [run] = await getDb()
    .select()
    .from(noteGenerationRuns)
    .where(eq(noteGenerationRuns.noteId, noteId))
    .orderBy(desc(noteGenerationRuns.createdAt))
    .limit(1);
  return run ?? null;
}

export async function updateRun(
  runId: string,
  userId: string,
  updates: RunUpdate,
): Promise<NoteGenerationRun> {
  const run = await findRunById(runId, userId);
  if (!run) throw new Error("run not found or not owned by user");
  const [updated] = await getDb()
    .update(noteGenerationRuns)
    .set(updates)
    .where(eq(noteGenerationRuns.id, runId))
    .returning();
  if (!updated) throw new Error("update returned no row");
  return updated;
}

export async function listRunsForNote(
  noteId: string,
  userId: string,
): Promise<NoteGenerationRun[]> {
  const note = await findNoteById(noteId, userId);
  if (!note) throw new Error("note not found or not owned by user");
  return getDb()
    .select()
    .from(noteGenerationRuns)
    .where(eq(noteGenerationRuns.noteId, noteId))
    .orderBy(desc(noteGenerationRuns.createdAt));
}
