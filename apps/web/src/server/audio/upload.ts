import type { AudioFile, ProcessingJob } from "../db/schema.ts";

export const ALLOWED_AUDIO_EXTENSIONS = [
  "m4a",
  "mp3",
  "wav",
  "ogg",
  "webm",
  "aac",
  "mp4",
  "flac",
] as const;

export function isAllowedAudioExtension(extension: string): boolean {
  return (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(extension);
}

export function extensionOf(filename: string): string {
  const lastDot = filename.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === filename.length - 1) return "";
  return filename.slice(lastDot + 1).toLowerCase();
}

/** Strip path components and control characters before persisting a name. */
export function cleanOriginalFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "audio";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(0, 255) || "audio";
}

export function partsCountFor(
  sizeBytes: number,
  partSizeBytes: number,
): number {
  if (sizeBytes <= 0 || partSizeBytes <= 0) return 0;
  return Math.ceil(sizeBytes / partSizeBytes);
}

export interface AudioSummary {
  id: string;
  status: string;
  originalFilename: string | null;
  mimeType: string | null;
  sizeBytes: number;
  durationMs: number | null;
  partSizeBytes: number | null;
  partsCount: number | null;
  createdAt: Date;
}

export function toAudioSummary(file: AudioFile): AudioSummary {
  return {
    id: file.id,
    status: file.status,
    originalFilename: file.originalFilename,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    durationMs: file.durationMs,
    partSizeBytes: file.partSizeBytes,
    partsCount: file.partsCount,
    createdAt: file.createdAt,
  };
}

export interface JobSummary {
  id: string;
  status: string;
  stage: string | null;
  progressPercent: number;
  attemptCount: number;
  maxAttempts: number;
  failureCode: string | null;
  failureReason: string | null;
  deadLettered: boolean;
  updatedAt: Date;
}

export function toJobSummary(job: ProcessingJob | null): JobSummary | null {
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    progressPercent: job.progressPercent,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    failureCode: job.failureCode,
    failureReason: job.failureReason,
    deadLettered: job.deadLetteredAt !== null,
    updatedAt: job.updatedAt,
  };
}
