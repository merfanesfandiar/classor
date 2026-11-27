import {
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const appSchema = pgSchema("app");

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = appSchema.table("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  ...timestamps,
});

export const sessions = appSchema.table(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    index("sessions_user_id_idx").on(table.userId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const passwordResetTokens = appSchema.table(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index("password_reset_tokens_user_id_idx").on(table.userId)],
);

// --- Phase 2: courses, lectures, audio, jobs, transcripts, glossary ---

export const courses = appSchema.table(
  "courses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    ...timestamps,
  },
  (table) => [index("courses_user_id_idx").on(table.userId)],
);

export const lectureSessions = appSchema.table(
  "lecture_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("uploaded"),
    durationMs: integer("duration_ms"),
    audioRetention: text("audio_retention").notNull().default("keep"),
    ...timestamps,
  },
  (table) => [
    index("lecture_sessions_user_id_idx").on(table.userId),
    index("lecture_sessions_course_id_idx").on(table.courseId),
    index("lecture_sessions_status_idx").on(table.status),
  ],
);

export const audioFiles = appSchema.table(
  "audio_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lectureSessionId: uuid("lecture_session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes").notNull(),
    durationMs: integer("duration_ms"),
    checksum: text("checksum"),
    ...timestamps,
  },
  (table) => [
    index("audio_files_lecture_session_id_idx").on(table.lectureSessionId),
  ],
);

export const processingJobs = appSchema.table(
  "processing_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lectureSessionId: uuid("lecture_session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("uploaded"),
    stage: text("stage"),
    progressPercent: integer("progress_percent").notNull().default(0),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    failureReason: text("failure_reason"),
    failureDetail: text("failure_detail"),
    checkpoint: jsonb("checkpoint"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("processing_jobs_lecture_session_id_idx").on(table.lectureSessionId),
    index("processing_jobs_status_idx").on(table.status),
  ],
);

export const transcripts = appSchema.table(
  "transcripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lectureSessionId: uuid("lecture_session_id")
      .notNull()
      .references(() => lectureSessions.id, { onDelete: "cascade" }),
    version: text("version").notNull(), // "raw" or "corrected"
    language: text("language").notNull().default("fa"),
    fullText: text("full_text").notNull().default(""),
    ...timestamps,
  },
  (table) => [
    index("transcripts_lecture_session_id_idx").on(table.lectureSessionId),
    index("transcripts_version_idx").on(table.lectureSessionId, table.version),
  ],
);

export const transcriptSegments = appSchema.table(
  "transcript_segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transcriptId: uuid("transcript_id")
      .notNull()
      .references(() => transcripts.id, { onDelete: "cascade" }),
    segmentIndex: integer("segment_index").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    text: text("text").notNull(),
    confidence: real("confidence"),
    edited: boolean("edited").notNull().default(false),
    uncertain: boolean("uncertain").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index("transcript_segments_transcript_id_idx").on(table.transcriptId),
    index("transcript_segments_time_idx").on(table.transcriptId, table.startMs),
  ],
);

export const glossaryTerms = appSchema.table(
  "glossary_terms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    canonical: text("canonical").notNull(),
    misTranscriptions: jsonb("mis_transcriptions").notNull().default([]),
    ...timestamps,
  },
  (table) => [index("glossary_terms_course_id_idx").on(table.courseId)],
);

export type User = typeof users.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type LectureSession = typeof lectureSessions.$inferSelect;
export type AudioFile = typeof audioFiles.$inferSelect;
export type ProcessingJob = typeof processingJobs.$inferSelect;
export type Transcript = typeof transcripts.$inferSelect;
export type TranscriptSegment = typeof transcriptSegments.$inferSelect;
export type GlossaryTerm = typeof glossaryTerms.$inferSelect;
