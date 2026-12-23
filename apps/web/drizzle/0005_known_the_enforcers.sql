DROP INDEX "app"."processing_jobs_lecture_session_id_idx";--> statement-breakpoint
DROP INDEX "app"."transcripts_version_idx";--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD COLUMN "upload_id" text;--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD COLUMN "part_size_bytes" integer;--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD COLUMN "parts_count" integer;--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD COLUMN "uploaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."lecture_sessions" ADD COLUMN "audio_delete_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."lecture_sessions" ADD COLUMN "audio_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD COLUMN "failure_code" text;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD COLUMN "cancel_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD COLUMN "dead_lettered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD COLUMN "worker_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "audio_files_storage_key_unique" ON "app"."audio_files" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "audio_files_upload_id_idx" ON "app"."audio_files" USING btree ("upload_id");--> statement-breakpoint
CREATE UNIQUE INDEX "glossary_terms_course_canonical_unique" ON "app"."glossary_terms" USING btree ("course_id","canonical");--> statement-breakpoint
CREATE INDEX "lecture_sessions_audio_delete_after_idx" ON "app"."lecture_sessions" USING btree ("audio_delete_after");--> statement-breakpoint
CREATE UNIQUE INDEX "processing_jobs_lecture_session_id_unique" ON "app"."processing_jobs" USING btree ("lecture_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transcript_segments_transcript_index_unique" ON "app"."transcript_segments" USING btree ("transcript_id","segment_index");--> statement-breakpoint
CREATE UNIQUE INDEX "transcripts_lecture_version_unique" ON "app"."transcripts" USING btree ("lecture_session_id","version");