import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  audioFiles,
  lectureSessions,
  processingJobs,
  type ProcessingJob,
} from "../db/schema.ts";

export type JobStatus =
  | "uploaded"
  | "preparing"
  | "transcribing"
  | "correcting"
  | "ready"
  | "failed"
  | "cancelled";

export const ACTIVE_JOB_STATUSES: JobStatus[] = [
  "uploaded",
  "preparing",
  "transcribing",
  "correcting",
];

const ACTIVE_STATUSES: JobStatus[] = ACTIVE_JOB_STATUSES;

const FORWARD_RANK: Record<string, number> = {
  preparing: 1,
  transcribing: 2,
  correcting: 3,
};

/**
 * Worker progress updates may only stay on the current stage or move forward
 * along preparing -> transcribing -> correcting. Terminal states are reached
 * only through the dedicated complete/fail/cancel transitions.
 */
export function canAdvanceJobStatus(from: string, to: string): boolean {
  const fromRank = FORWARD_RANK[from];
  const toRank = FORWARD_RANK[to];
  if (fromRank === undefined || toRank === undefined) return false;
  return toRank >= fromRank;
}

export interface JobUpdate {
  status?: JobStatus;
  stage?: string | null;
  progressPercent?: number;
  failureReason?: string | null;
  failureDetail?: string | null;
  failureCode?: string | null;
  checkpoint?: unknown;
  cancelRequestedAt?: Date | null;
  deadLetteredAt?: Date | null;
  lockedAt?: Date | null;
  workerId?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export async function ensureJobForLecture(
  lectureSessionId: string,
): Promise<ProcessingJob> {
  const [created] = await getDb()
    .insert(processingJobs)
    .values({ lectureSessionId })
    .onConflictDoNothing({ target: processingJobs.lectureSessionId })
    .returning();
  if (created) return created;
  const existing = await findJobForLecture(lectureSessionId);
  if (!existing) throw new Error("job upsert returned no row");
  return existing;
}

export async function prepareFreshJobForLecture(
  lectureSessionId: string,
): Promise<ProcessingJob> {
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx
      .insert(processingJobs)
      .values({ lectureSessionId })
      .onConflictDoNothing({ target: processingJobs.lectureSessionId });
    const [job] = await tx
      .update(processingJobs)
      .set({
        status: "uploaded",
        stage: "uploaded",
        progressPercent: 0,
        attemptCount: 0,
        failureReason: null,
        failureDetail: null,
        failureCode: null,
        checkpoint: null,
        cancelRequestedAt: null,
        deadLetteredAt: null,
        lockedAt: null,
        workerId: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.lectureSessionId, lectureSessionId))
      .returning();
    if (!job) throw new Error("job upsert returned no row");
    return job;
  });
}

export async function findJobForLecture(
  lectureSessionId: string,
): Promise<ProcessingJob | null> {
  const [job] = await getDb()
    .select()
    .from(processingJobs)
    .where(eq(processingJobs.lectureSessionId, lectureSessionId))
    .limit(1);
  return job ?? null;
}

export async function findJobById(
  jobId: string,
): Promise<ProcessingJob | null> {
  const [job] = await getDb()
    .select()
    .from(processingJobs)
    .where(eq(processingJobs.id, jobId))
    .limit(1);
  return job ?? null;
}

export async function findJobForOwner(
  lectureSessionId: string,
  userId: string,
): Promise<ProcessingJob | null> {
  const [row] = await getDb()
    .select({ job: processingJobs })
    .from(processingJobs)
    .innerJoin(
      lectureSessions,
      eq(processingJobs.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(processingJobs.lectureSessionId, lectureSessionId),
        eq(lectureSessions.userId, userId),
      ),
    )
    .limit(1);
  return row?.job ?? null;
}

export async function updateJob(
  jobId: string,
  updates: JobUpdate,
): Promise<ProcessingJob | null> {
  const [job] = await getDb()
    .update(processingJobs)
    .set(updates)
    .where(eq(processingJobs.id, jobId))
    .returning();
  return job ?? null;
}

/**
 * Atomically claim a job for one worker. The conditional update is the
 * idempotency boundary: two workers racing on the same row produce exactly
 * one winner. Failed jobs can be claimed again for retry; cancelled and ready
 * jobs cannot.
 */
export async function claimJob(
  jobId: string,
  workerId: string,
): Promise<ProcessingJob | null> {
  const [job] = await getDb()
    .update(processingJobs)
    .set({
      status: "preparing",
      stage: "preparing",
      progressPercent: 5,
      attemptCount: sql`${processingJobs.attemptCount} + 1`,
      workerId,
      lockedAt: new Date(),
      startedAt: sql`coalesce(${processingJobs.startedAt}, now())`,
      finishedAt: null,
      failureReason: null,
      failureDetail: null,
      failureCode: null,
    })
    .where(
      and(
        eq(processingJobs.id, jobId),
        inArray(processingJobs.status, ["uploaded", "failed"]),
        sql`${processingJobs.cancelRequestedAt} is null`,
        sql`${processingJobs.deadLetteredAt} is null`,
      ),
    )
    .returning();
  return job ?? null;
}

export async function resetJobForRetryForOwner(
  userId: string,
  lectureSessionId: string,
): Promise<ProcessingJob | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(processingJobs)
      .set({
        status: "uploaded",
        stage: "uploaded",
        progressPercent: 0,
        attemptCount: 0,
        failureReason: null,
        failureDetail: null,
        failureCode: null,
        cancelRequestedAt: null,
        deadLetteredAt: null,
        lockedAt: null,
        workerId: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(processingJobs.lectureSessionId, lectureSessionId),
          inArray(processingJobs.status, ["failed", "cancelled"]),
          sql`exists (
            select 1 from ${lectureSessions}
            where ${lectureSessions.id} = ${processingJobs.lectureSessionId}
              and ${lectureSessions.userId} = ${userId}
          )`,
        ),
      )
      .returning();
    if (!job) return null;
    await tx
      .update(lectureSessions)
      .set({ status: "uploaded", updatedAt: new Date() })
      .where(eq(lectureSessions.id, lectureSessionId));
    return job;
  });
}

export async function requestJobCancelForOwner(
  userId: string,
  lectureSessionId: string,
): Promise<ProcessingJob | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(processingJobs)
      .set({
        status: "cancelled",
        stage: "cancelled",
        cancelRequestedAt: new Date(),
        finishedAt: new Date(),
        lockedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(processingJobs.lectureSessionId, lectureSessionId),
          inArray(processingJobs.status, ACTIVE_STATUSES),
          sql`exists (
            select 1 from ${lectureSessions}
            where ${lectureSessions.id} = ${processingJobs.lectureSessionId}
              and ${lectureSessions.userId} = ${userId}
          )`,
        ),
      )
      .returning();
    if (!job) return null;
    await tx
      .update(lectureSessions)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(lectureSessions.id, lectureSessionId));
    return job;
  });
}

export async function listUploadedAudioForLecture(
  lectureSessionId: string,
): Promise<string[]> {
  const rows = await getDb()
    .select({ key: audioFiles.storageKey })
    .from(audioFiles)
    .where(
      and(
        eq(audioFiles.lectureSessionId, lectureSessionId),
        eq(audioFiles.status, "uploaded"),
      ),
    );
  return rows.map((row) => row.key);
}
