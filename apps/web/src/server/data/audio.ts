import { and, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { audioFiles, lectureSessions, type AudioFile } from "../db/schema.ts";

/** Pending upload intents older than this do not count against concurrency. */
const STALE_PENDING_HOURS = 24;

export interface PendingUploadInput {
  lectureSessionId: string;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadId: string;
  partSizeBytes: number;
  partsCount: number;
}

export async function createPendingAudioFile(
  input: PendingUploadInput,
): Promise<AudioFile> {
  const [file] = await getDb()
    .insert(audioFiles)
    .values({
      lectureSessionId: input.lectureSessionId,
      storageKey: input.storageKey,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploadId: input.uploadId,
      partSizeBytes: input.partSizeBytes,
      partsCount: input.partsCount,
      status: "pending",
    })
    .returning();
  if (!file) throw new Error("insert returned no row");
  return file;
}

export async function createPendingAudioFileOwned(
  userId: string,
  input: PendingUploadInput,
): Promise<AudioFile | null> {
  const [lecture] = await getDb()
    .select({ id: lectureSessions.id })
    .from(lectureSessions)
    .where(
      and(
        eq(lectureSessions.id, input.lectureSessionId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .limit(1);
  if (!lecture) return null;
  return createPendingAudioFile(input);
}

export async function listAudioFilesForLectureOwned(
  lectureSessionId: string,
  userId: string,
): Promise<AudioFile[]> {
  const db = getDb();
  const rows = await db
    .select({ file: audioFiles })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(audioFiles.lectureSessionId, lectureSessionId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .orderBy(desc(audioFiles.createdAt));
  return rows.map((row) => row.file);
}

async function findByOwner(
  lectureSessionId: string,
  userId: string,
  audioFileId: string,
  status?: string,
): Promise<AudioFile | null> {
  const conditions = [
    eq(audioFiles.id, audioFileId),
    eq(audioFiles.lectureSessionId, lectureSessionId),
    eq(lectureSessions.userId, userId),
  ];
  if (status) conditions.push(eq(audioFiles.status, status));
  const [row] = await getDb()
    .select({ file: audioFiles })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(and(...conditions))
    .limit(1);
  return row?.file ?? null;
}

export async function findAudioFileForOwner(
  lectureSessionId: string,
  userId: string,
  audioFileId: string,
): Promise<AudioFile | null> {
  return findByOwner(lectureSessionId, userId, audioFileId);
}

export async function findPendingAudioFileForOwner(
  lectureSessionId: string,
  userId: string,
  audioFileId: string,
): Promise<AudioFile | null> {
  return findByOwner(lectureSessionId, userId, audioFileId, "pending");
}

export async function findUploadedAudioForOwner(
  lectureSessionId: string,
  userId: string,
  audioFileId?: string,
): Promise<AudioFile | null> {
  const conditions = [
    eq(audioFiles.lectureSessionId, lectureSessionId),
    eq(lectureSessions.userId, userId),
    eq(audioFiles.status, "uploaded"),
  ];
  if (audioFileId) conditions.push(eq(audioFiles.id, audioFileId));
  const [row] = await getDb()
    .select({ file: audioFiles })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(and(...conditions))
    .orderBy(desc(audioFiles.createdAt))
    .limit(1);
  return row?.file ?? null;
}

export async function latestPendingUploadForLecture(
  lectureSessionId: string,
  userId: string,
): Promise<AudioFile | null> {
  const [row] = await getDb()
    .select({ file: audioFiles })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(audioFiles.lectureSessionId, lectureSessionId),
        eq(audioFiles.status, "pending"),
        eq(lectureSessions.userId, userId),
      ),
    )
    .orderBy(desc(audioFiles.createdAt))
    .limit(1);
  return row?.file ?? null;
}

export async function countPendingUploadsForUser(
  userId: string,
): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_PENDING_HOURS * 60 * 60 * 1000);
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(audioFiles.status, "pending"),
        gt(audioFiles.createdAt, cutoff),
        eq(lectureSessions.userId, userId),
      ),
    );
  return row?.count ?? 0;
}

export async function markAudioFileUploadedOwned(
  userId: string,
  audioFileId: string,
  input: {
    sizeBytes: number;
    durationMs: number;
    mimeType: string;
    checksum: string | null;
  },
): Promise<AudioFile | null> {
  const [file] = await getDb()
    .update(audioFiles)
    .set({
      status: "uploaded",
      sizeBytes: input.sizeBytes,
      durationMs: input.durationMs,
      mimeType: input.mimeType,
      checksum: input.checksum,
      uploadedAt: new Date(),
    })
    .where(
      and(
        eq(audioFiles.id, audioFileId),
        eq(audioFiles.status, "pending"),
        sql`exists (
          select 1 from ${lectureSessions}
          where ${lectureSessions.id} = ${audioFiles.lectureSessionId}
            and ${lectureSessions.userId} = ${userId}
        )`,
      ),
    )
    .returning();
  return file ?? null;
}

export async function deleteAudioFileRows(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) {
    await getDb().delete(audioFiles).where(eq(audioFiles.id, id));
  }
}

export async function deletePendingAudioFileOwned(
  userId: string,
  audioFileId: string,
): Promise<boolean> {
  const deleted = await getDb()
    .delete(audioFiles)
    .where(
      and(
        eq(audioFiles.id, audioFileId),
        eq(audioFiles.status, "pending"),
        sql`exists (
          select 1 from ${lectureSessions}
          where ${lectureSessions.id} = ${audioFiles.lectureSessionId}
            and ${lectureSessions.userId} = ${userId}
        )`,
      ),
    )
    .returning({ id: audioFiles.id });
  return deleted.length > 0;
}

export interface ExpiredAudioRow {
  lectureId: string;
  storageKey: string;
}

/** Audio objects whose retention window has passed and were not cleaned yet. */
export async function listExpiredAudioRows(
  now: Date,
): Promise<ExpiredAudioRow[]> {
  const rows = await getDb()
    .select({
      lectureId: audioFiles.lectureSessionId,
      storageKey: audioFiles.storageKey,
    })
    .from(audioFiles)
    .innerJoin(
      lectureSessions,
      eq(audioFiles.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(audioFiles.status, "uploaded"),
        sql`${lectureSessions.audioDeleteAfter} is not null`,
        sql`${lectureSessions.audioDeleteAfter} <= ${now}`,
        sql`${lectureSessions.audioDeletedAt} is null`,
      ),
    );
  return rows;
}

export async function markLectureAudioDeleted(
  lectureId: string,
  at: Date,
): Promise<void> {
  await getDb()
    .update(lectureSessions)
    .set({ audioDeletedAt: at, updatedAt: at })
    .where(eq(lectureSessions.id, lectureId));
}
