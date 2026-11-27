CREATE TABLE "app"."audio_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lecture_session_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"original_filename" text,
	"mime_type" text,
	"size_bytes" integer NOT NULL,
	"duration_ms" integer,
	"checksum" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."glossary_terms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"canonical" text NOT NULL,
	"mis_transcriptions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."lecture_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"duration_ms" integer,
	"audio_retention" text DEFAULT 'keep' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."processing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lecture_session_id" uuid NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"stage" text,
	"progress_percent" integer DEFAULT 0 NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"failure_reason" text,
	"failure_detail" text,
	"checkpoint" jsonb,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."transcript_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transcript_id" uuid NOT NULL,
	"segment_index" integer NOT NULL,
	"start_ms" integer NOT NULL,
	"end_ms" integer NOT NULL,
	"text" text NOT NULL,
	"confidence" real,
	"edited" boolean DEFAULT false NOT NULL,
	"uncertain" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."transcripts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lecture_session_id" uuid NOT NULL,
	"version" text NOT NULL,
	"language" text DEFAULT 'fa' NOT NULL,
	"full_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app"."audio_files" ADD CONSTRAINT "audio_files_lecture_session_id_lecture_sessions_id_fk" FOREIGN KEY ("lecture_session_id") REFERENCES "app"."lecture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."courses" ADD CONSTRAINT "courses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."glossary_terms" ADD CONSTRAINT "glossary_terms_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "app"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."lecture_sessions" ADD CONSTRAINT "lecture_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "app"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."lecture_sessions" ADD CONSTRAINT "lecture_sessions_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "app"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."processing_jobs" ADD CONSTRAINT "processing_jobs_lecture_session_id_lecture_sessions_id_fk" FOREIGN KEY ("lecture_session_id") REFERENCES "app"."lecture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."transcript_segments" ADD CONSTRAINT "transcript_segments_transcript_id_transcripts_id_fk" FOREIGN KEY ("transcript_id") REFERENCES "app"."transcripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."transcripts" ADD CONSTRAINT "transcripts_lecture_session_id_lecture_sessions_id_fk" FOREIGN KEY ("lecture_session_id") REFERENCES "app"."lecture_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audio_files_lecture_session_id_idx" ON "app"."audio_files" USING btree ("lecture_session_id");--> statement-breakpoint
CREATE INDEX "courses_user_id_idx" ON "app"."courses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "glossary_terms_course_id_idx" ON "app"."glossary_terms" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "lecture_sessions_user_id_idx" ON "app"."lecture_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "lecture_sessions_course_id_idx" ON "app"."lecture_sessions" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "lecture_sessions_status_idx" ON "app"."lecture_sessions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "processing_jobs_lecture_session_id_idx" ON "app"."processing_jobs" USING btree ("lecture_session_id");--> statement-breakpoint
CREATE INDEX "processing_jobs_status_idx" ON "app"."processing_jobs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "transcript_segments_transcript_id_idx" ON "app"."transcript_segments" USING btree ("transcript_id");--> statement-breakpoint
CREATE INDEX "transcript_segments_time_idx" ON "app"."transcript_segments" USING btree ("transcript_id","start_ms");--> statement-breakpoint
CREATE INDEX "transcripts_lecture_session_id_idx" ON "app"."transcripts" USING btree ("lecture_session_id");--> statement-breakpoint
CREATE INDEX "transcripts_version_idx" ON "app"."transcripts" USING btree ("lecture_session_id","version");