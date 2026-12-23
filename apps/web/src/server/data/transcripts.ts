import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import {
  lectureSessions,
  transcriptSegments,
  transcripts,
  type Transcript,
  type TranscriptSegment,
} from "../db/schema.ts";

export type { Transcript, TranscriptSegment } from "../db/schema.ts";
export type { GlossaryTerm } from "../db/schema.ts";
export type { Note, NoteVersion } from "../db/schema.ts";

export interface TranscriptWithSegments {
  transcript: Transcript;
  segments: TranscriptSegment[];
}

export interface TranscriptSegmentInput {
  startMs: number;
  endMs: number;
  text: string;
  confidence?: number | null;
  edited?: boolean;
  uncertain?: boolean;
}

/** Reject malformed provider output before it reaches the database. */
export function validateSegmentTimeline(
  segments: TranscriptSegmentInput[],
): boolean {
  let previousStart = -1;
  for (const segment of segments) {
    if (segment.endMs < segment.startMs) return false;
    if (segment.startMs < previousStart) return false;
    if (segment.text.trim().length === 0) return false;
    previousStart = segment.startMs;
  }
  return true;
}

/**
 * Read a lecture's transcript and ordered segments, scoped to the owner in
 * the same query. Returns null when the lecture is not owned or has no
 * transcript for that version.
 */
export async function findTranscriptForLecture(
  lectureSessionId: string,
  userId: string,
  version: string,
): Promise<TranscriptWithSegments | null> {
  const [transcript] = await getDb()
    .select({ transcript: transcripts })
    .from(transcripts)
    .innerJoin(
      lectureSessions,
      eq(transcripts.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(transcripts.lectureSessionId, lectureSessionId),
        eq(transcripts.version, version),
        eq(lectureSessions.userId, userId),
      ),
    )
    .orderBy(desc(transcripts.createdAt))
    .limit(1);
  if (!transcript) return null;

  const segments = await getDb()
    .select()
    .from(transcriptSegments)
    .where(eq(transcriptSegments.transcriptId, transcript.transcript.id))
    .orderBy(asc(transcriptSegments.segmentIndex));
  return { transcript: transcript.transcript, segments };
}

export async function findTranscriptVersion(
  lectureSessionId: string,
  version: string,
): Promise<TranscriptWithSegments | null> {
  const [transcript] = await getDb()
    .select()
    .from(transcripts)
    .where(
      and(
        eq(transcripts.lectureSessionId, lectureSessionId),
        eq(transcripts.version, version),
      ),
    )
    .limit(1);
  if (!transcript) return null;
  const segments = await getDb()
    .select()
    .from(transcriptSegments)
    .where(eq(transcriptSegments.transcriptId, transcript.id))
    .orderBy(asc(transcriptSegments.segmentIndex));
  return { transcript, segments };
}

/**
 * Idempotently replace one transcript version. Processing retries may deliver
 * the same chunk/version twice; the unique (lecture, version) and
 * (transcript, index) constraints plus delete-and-insert in one transaction
 * make the final state deterministic.
 */
export async function replaceTranscriptVersion(
  lectureSessionId: string,
  version: "raw" | "corrected",
  language: string,
  segments: TranscriptSegmentInput[],
): Promise<TranscriptWithSegments> {
  if (!validateSegmentTimeline(segments)) {
    throw new Error("invalid transcript timeline");
  }
  const fullText = segments.map((segment) => segment.text.trim()).join(" ");
  const db = getDb();
  return db.transaction(async (tx) => {
    const [transcript] = await tx
      .insert(transcripts)
      .values({ lectureSessionId, version, language, fullText })
      .onConflictDoUpdate({
        target: [transcripts.lectureSessionId, transcripts.version],
        set: { language, fullText, updatedAt: new Date() },
      })
      .returning();
    if (!transcript) throw new Error("transcript upsert returned no row");

    await tx
      .delete(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, transcript.id));
    if (segments.length > 0) {
      await tx.insert(transcriptSegments).values(
        segments.map((segment, index) => ({
          transcriptId: transcript.id,
          segmentIndex: index,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.text.trim(),
          confidence: segment.confidence ?? null,
          edited: segment.edited ?? false,
          uncertain: segment.uncertain ?? false,
        })),
      );
    }
    const stored = await tx
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, transcript.id))
      .orderBy(asc(transcriptSegments.segmentIndex));
    return { transcript, segments: stored };
  });
}

/** Raw transcripts are immutable; users edit only the corrected version. */
export async function updateSegmentTextForOwner(
  segmentId: string,
  lectureSessionId: string,
  userId: string,
  text: string,
): Promise<TranscriptSegment | null> {
  const db = getDb();
  const [owned] = await db
    .select({ transcriptId: transcripts.id })
    .from(transcriptSegments)
    .innerJoin(transcripts, eq(transcriptSegments.transcriptId, transcripts.id))
    .innerJoin(
      lectureSessions,
      eq(transcripts.lectureSessionId, lectureSessions.id),
    )
    .where(
      and(
        eq(transcriptSegments.id, segmentId),
        eq(transcripts.lectureSessionId, lectureSessionId),
        eq(transcripts.version, "corrected"),
        eq(lectureSessions.userId, userId),
      ),
    )
    .limit(1);
  if (!owned) return null;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(transcriptSegments)
      .set({ text: text.trim(), edited: true, updatedAt: new Date() })
      .where(eq(transcriptSegments.id, segmentId))
      .returning();
    if (!updated) return null;
    const all = await tx
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.transcriptId, owned.transcriptId))
      .orderBy(asc(transcriptSegments.segmentIndex));
    await tx
      .update(transcripts)
      .set({
        fullText: all.map((segment) => segment.text.trim()).join(" "),
        updatedAt: new Date(),
      })
      .where(eq(transcripts.id, owned.transcriptId));
    return updated;
  });
}
