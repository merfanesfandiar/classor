import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  audioFiles,
  glossaryTerms,
  lectureSessions,
  processingJobs,
  type AudioFile,
  type GlossaryTerm,
  type LectureSession,
  type ProcessingJob,
} from "../db/schema.ts";

export interface JobBundle {
  job: ProcessingJob;
  lecture: LectureSession;
  audio: AudioFile;
  glossary: GlossaryTerm[];
}

/** Internal worker view: the job row plus the lecture/audio it belongs to. */
export async function findJobBundle(jobId: string): Promise<JobBundle | null> {
  const [row] = await getDb()
    .select({
      job: processingJobs,
      lecture: lectureSessions,
    })
    .from(processingJobs)
    .innerJoin(
      lectureSessions,
      eq(processingJobs.lectureSessionId, lectureSessions.id),
    )
    .where(eq(processingJobs.id, jobId))
    .limit(1);
  if (!row) return null;
  const [audio] = await getDb()
    .select()
    .from(audioFiles)
    .where(
      and(
        eq(audioFiles.lectureSessionId, row.lecture.id),
        eq(audioFiles.status, "uploaded"),
      ),
    )
    .orderBy(desc(audioFiles.createdAt))
    .limit(1);
  if (!audio) return null;
  const glossary = await getDb()
    .select()
    .from(glossaryTerms)
    .where(eq(glossaryTerms.courseId, row.lecture.courseId));
  return { job: row.job, lecture: row.lecture, audio, glossary };
}

export async function markJobComplete(
  jobId: string,
  retentionDays: number,
): Promise<ProcessingJob | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(processingJobs)
      .set({
        status: "ready",
        stage: "ready",
        progressPercent: 100,
        failureReason: null,
        failureDetail: null,
        failureCode: null,
        deadLetteredAt: null,
        lockedAt: null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(processingJobs.id, jobId),
          inArray(processingJobs.status, [
            "preparing",
            "transcribing",
            "correcting",
          ]),
          sql`${processingJobs.cancelRequestedAt} is null`,
        ),
      )
      .returning();
    if (!job) return null;
    await tx
      .update(lectureSessions)
      .set({
        status: "ready",
        audioDeleteAfter:
          retentionDays > 0
            ? new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000)
            : null,
        updatedAt: new Date(),
      })
      .where(eq(lectureSessions.id, job.lectureSessionId));
    return job;
  });
}

export async function markJobFailed(
  jobId: string,
  failure: {
    code: string;
    reason: string;
    detail: string | null;
    deadLettered: boolean;
  },
): Promise<ProcessingJob | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(processingJobs)
      .set({
        status: "failed",
        stage: "failed",
        failureCode: failure.code,
        failureReason: failure.reason,
        failureDetail: failure.detail,
        deadLetteredAt: failure.deadLettered ? new Date() : null,
        lockedAt: null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(processingJobs.id, jobId),
          inArray(processingJobs.status, [
            "preparing",
            "transcribing",
            "correcting",
          ]),
          sql`${processingJobs.cancelRequestedAt} is null`,
        ),
      )
      .returning();
    if (!job) return null;
    await tx
      .update(lectureSessions)
      .set({ status: "failed", updatedAt: new Date() })
      .where(eq(lectureSessions.id, job.lectureSessionId));
    return job;
  });
}

export async function findLectureOwnerId(
  lectureSessionId: string,
): Promise<string | null> {
  const [row] = await getDb()
    .select({ userId: lectureSessions.userId })
    .from(lectureSessions)
    .where(eq(lectureSessions.id, lectureSessionId))
    .limit(1);
  return row?.userId ?? null;
}
