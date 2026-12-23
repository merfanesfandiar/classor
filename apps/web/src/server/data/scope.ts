import {
  deleteAllSessionsForUser,
  deleteSessionForUser,
  listSessionsForUser,
  touchSession,
} from "./sessions.ts";
import { deleteResetTokensForUser } from "./reset-tokens.ts";
import {
  appendNoteVersion,
  createNote,
  createNoteVersion,
  deleteNote,
  findNoteById,
  findNoteForLecture,
  findNoteVersionById,
  listNoteVersions,
  listNotesForUser,
  setCurrentVersion,
  updateNoteTitle,
} from "./notes.ts";
import {
  createGenerationRun,
  findActiveRunForNote,
  findLatestRunForNote,
  findRunById,
  listRunsForNote,
  updateRun,
  type RunUpdate,
} from "./note-generation-runs.ts";
import {
  createUsageRecord,
  listUsageRecordsForUser,
  sumUserTokens,
  type UserTokenTotals,
} from "./usage-records.ts";
import {
  findTranscriptForLecture,
  updateSegmentTextForOwner,
  type TranscriptWithSegments,
} from "./transcripts.ts";
import {
  findLectureWithOwner,
  updateLectureStatusForOwner,
} from "./lectures.ts";
import {
  createGlossaryTermOwned,
  deleteGlossaryTermOwned,
  listGlossaryForCourseOwned,
  updateGlossaryTermOwned,
} from "./glossary.ts";
import {
  countPendingUploadsForUser,
  createPendingAudioFileOwned,
  deletePendingAudioFileOwned,
  findAudioFileForOwner,
  findPendingAudioFileForOwner,
  findUploadedAudioForOwner,
  latestPendingUploadForLecture,
  listAudioFilesForLectureOwned,
  markAudioFileUploadedOwned,
  type PendingUploadInput,
} from "./audio.ts";
import {
  ensureJobForLecture,
  findJobForOwner,
  prepareFreshJobForLecture,
  requestJobCancelForOwner,
  resetJobForRetryForOwner,
} from "./processing-jobs.ts";
import { recordNotesConsent } from "./users.ts";
import { findCourseForOwner } from "./courses.ts";
import type { Course } from "../db/schema.ts";
import type {
  AudioFile,
  GlossaryTerm,
  LectureSession,
  ProcessingJob,
  TranscriptSegment,
} from "../db/schema.ts";
import type {
  Note,
  NoteGenerationRun,
  NoteVersion,
  Session,
  UsageRecord,
} from "../db/schema.ts";

/**
 * The ownership boundary. Every read/write of user-owned rows after identity
 * is established goes through this closure, which injects userId into every
 * predicate by construction — a forgotten authorization check is structurally
 * impossible here. ESLint bans importing src/server/db outside src/server/data.
 */
export function forUser(userId: string) {
  return {
    userId,
    consent: {
      record: (at: Date): Promise<void> => recordNotesConsent(userId, at),
    },
    sessions: {
      list: (): Promise<Session[]> => listSessionsForUser(userId),
      delete: (sessionId: string): Promise<boolean> =>
        deleteSessionForUser(userId, sessionId),
      deleteAll: (): Promise<number> => deleteAllSessionsForUser(userId),
      touch: (sessionId: string): Promise<void> =>
        touchSession(userId, sessionId),
    },
    resetTokens: {
      deleteAll: (): Promise<void> => deleteResetTokensForUser(userId),
    },
    courses: {
      findById: (courseId: string): Promise<Course | null> =>
        findCourseForOwner(courseId, userId),
    },
    lectures: {
      findById: (lectureId: string): Promise<LectureSession | null> =>
        findLectureWithOwner(lectureId, userId),
      updateStatus: (
        lectureId: string,
        status: string,
        durationMs?: number,
      ): Promise<boolean> =>
        updateLectureStatusForOwner(userId, lectureId, status, durationMs),
    },
    audio: {
      createPending: (input: PendingUploadInput): Promise<AudioFile | null> =>
        createPendingAudioFileOwned(userId, input),
      listForLecture: (lectureSessionId: string): Promise<AudioFile[]> =>
        listAudioFilesForLectureOwned(lectureSessionId, userId),
      findForLecture: (
        lectureSessionId: string,
        audioFileId?: string,
      ): Promise<AudioFile | null> =>
        findUploadedAudioForOwner(lectureSessionId, userId, audioFileId),
      findById: (
        lectureSessionId: string,
        audioFileId: string,
      ): Promise<AudioFile | null> =>
        findAudioFileForOwner(lectureSessionId, userId, audioFileId),
      findPendingById: (
        lectureSessionId: string,
        audioFileId: string,
      ): Promise<AudioFile | null> =>
        findPendingAudioFileForOwner(lectureSessionId, userId, audioFileId),
      latestPending: (lectureSessionId: string): Promise<AudioFile | null> =>
        latestPendingUploadForLecture(lectureSessionId, userId),
      countPending: (): Promise<number> => countPendingUploadsForUser(userId),
      markUploaded: (
        audioFileId: string,
        input: {
          sizeBytes: number;
          durationMs: number;
          mimeType: string;
          checksum: string | null;
        },
      ): Promise<AudioFile | null> =>
        markAudioFileUploadedOwned(userId, audioFileId, input),
      deletePending: (audioFileId: string): Promise<boolean> =>
        deletePendingAudioFileOwned(userId, audioFileId),
    },
    jobs: {
      ensure: (lectureSessionId: string): Promise<ProcessingJob> =>
        ensureJobForLecture(lectureSessionId),
      prepareFresh: (lectureSessionId: string): Promise<ProcessingJob> =>
        prepareFreshJobForLecture(lectureSessionId),
      findForLecture: (
        lectureSessionId: string,
      ): Promise<ProcessingJob | null> =>
        findJobForOwner(lectureSessionId, userId),
      cancel: (lectureSessionId: string): Promise<ProcessingJob | null> =>
        requestJobCancelForOwner(userId, lectureSessionId),
      retry: (lectureSessionId: string): Promise<ProcessingJob | null> =>
        resetJobForRetryForOwner(userId, lectureSessionId),
    },
    transcripts: {
      find: (
        lectureSessionId: string,
        version: string,
      ): Promise<TranscriptWithSegments | null> =>
        findTranscriptForLecture(lectureSessionId, userId, version),
      editSegment: (
        lectureSessionId: string,
        segmentId: string,
        text: string,
      ): Promise<TranscriptSegment | null> =>
        updateSegmentTextForOwner(segmentId, lectureSessionId, userId, text),
    },
    glossary: {
      listForCourse: (courseId: string): Promise<GlossaryTerm[]> =>
        listGlossaryForCourseOwned(courseId, userId),
      create: (
        courseId: string,
        canonical: string,
        misTranscriptions: string[],
      ): Promise<GlossaryTerm | null> =>
        createGlossaryTermOwned(userId, courseId, canonical, misTranscriptions),
      update: (
        termId: string,
        canonical: string,
        misTranscriptions: string[],
      ): Promise<GlossaryTerm | null> =>
        updateGlossaryTermOwned(userId, termId, canonical, misTranscriptions),
      delete: (termId: string): Promise<boolean> =>
        deleteGlossaryTermOwned(userId, termId),
    },
    notes: {
      create: (lectureSessionId: string, title: string): Promise<Note> =>
        createNote(userId, lectureSessionId, title),
      findById: (noteId: string): Promise<Note | null> =>
        findNoteById(noteId, userId),
      findForLecture: (lectureSessionId: string): Promise<Note | null> =>
        findNoteForLecture(lectureSessionId, userId),
      list: (): Promise<Note[]> => listNotesForUser(userId),
      updateTitle: (noteId: string, title: string): Promise<Note> =>
        updateNoteTitle(noteId, userId, title),
      setCurrentVersion: (
        noteId: string,
        versionId: string,
      ): Promise<Note | null> => setCurrentVersion(noteId, userId, versionId),
      delete: (noteId: string): Promise<boolean> => deleteNote(userId, noteId),
    },
    versions: {
      create: (
        noteId: string,
        versionNumber: number,
        document: unknown,
        metadata: unknown,
      ): Promise<NoteVersion> =>
        createNoteVersion(noteId, userId, versionNumber, document, metadata),
      append: (
        noteId: string,
        document: unknown,
        metadata: unknown,
      ): Promise<NoteVersion> =>
        appendNoteVersion(noteId, userId, document, metadata),
      list: (noteId: string): Promise<NoteVersion[]> =>
        listNoteVersions(noteId, userId),
      findById: (
        noteId: string,
        versionId: string,
      ): Promise<NoteVersion | null> =>
        findNoteVersionById(noteId, versionId, userId),
    },
    runs: {
      create: (noteId: string): Promise<NoteGenerationRun> =>
        createGenerationRun(noteId, userId),
      findById: (runId: string): Promise<NoteGenerationRun | null> =>
        findRunById(runId, userId),
      findActiveForNote: (noteId: string): Promise<NoteGenerationRun | null> =>
        findActiveRunForNote(noteId, userId),
      findLatestForNote: (noteId: string): Promise<NoteGenerationRun | null> =>
        findLatestRunForNote(noteId, userId),
      update: (runId: string, updates: RunUpdate): Promise<NoteGenerationRun> =>
        updateRun(runId, userId, updates),
      listForNote: (noteId: string): Promise<NoteGenerationRun[]> =>
        listRunsForNote(noteId, userId),
    },
    usage: {
      create: (
        purpose: string,
        model: string,
        gateway: string,
        inputTokens: number,
        outputTokens: number,
        estimatedCostUsd: number,
      ): Promise<UsageRecord> =>
        createUsageRecord(
          userId,
          purpose,
          model,
          gateway,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
        ),
      list: (): Promise<UsageRecord[]> => listUsageRecordsForUser(userId),
      sumTokens: (): Promise<UserTokenTotals> => sumUserTokens(userId),
    },
  };
}

export type UserDataScope = ReturnType<typeof forUser>;
