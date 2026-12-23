export interface LectureSummary {
  id: string;
  courseId: string;
  userId: string;
  title: string;
  status: string;
  durationMs: number | null;
  audioRetention: string;
  audioDeleteAfter: string | null;
  audioDeletedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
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
  updatedAt: string;
}

export interface PendingUpload {
  audioFileId: string;
  originalFilename: string | null;
  sizeBytes: number;
  partSizeBytes: number;
  partsCount: number;
  uploadedParts: number[];
}

export interface AudioState {
  audio: AudioSummary | null;
  pending: PendingUpload | null;
  job: JobSummary | null;
}

export interface TranscriptSegmentItem {
  id: string;
  segmentIndex: number;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  edited: boolean;
  uncertain: boolean;
}

export interface TranscriptVersion {
  id: string;
  version: string;
  segments: TranscriptSegmentItem[];
}

export const ACTIVE_JOB_STATUSES = [
  "uploaded",
  "preparing",
  "transcribing",
  "correcting",
] as const;

export function isActiveStatus(status: string | undefined | null): boolean {
  return (
    status !== undefined &&
    status !== null &&
    (ACTIVE_JOB_STATUSES as readonly string[]).includes(status)
  );
}
