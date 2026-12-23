import { fa } from "@/i18n/fa";
import { ApiClientError, apiDelete, apiGet, apiPost } from "@/lib/api-client";
import type { AudioState, PendingUpload } from "./types";

export const ALLOWED_UPLOAD_EXTENSIONS = [
  "m4a",
  "mp3",
  "wav",
  "ogg",
  "webm",
  "aac",
  "mp4",
  "flac",
] as const;

export interface PartRange {
  partNumber: number;
  start: number;
  end: number;
}

export interface UploadIntent {
  audioFileId: string;
  partSizeBytes: number;
  partsCount: number;
}

export interface UploadResult {
  audioFileId: string;
  durationMs: number | null;
  job: unknown;
}

export interface UploadCallbacks {
  onProgress?: (percent: number) => void;
  onRetry?: (partNumber: number) => void;
  signal?: AbortSignal;
}

const MAX_PART_RETRIES = 3;
const PART_CONCURRENCY = 2;
const SIGN_BATCH_SIZE = 500;

/** Byte range for each multipart part of a file. */
export function partRanges(
  sizeBytes: number,
  partSizeBytes: number,
): PartRange[] {
  if (sizeBytes <= 0 || partSizeBytes <= 0) return [];
  const count = Math.ceil(sizeBytes / partSizeBytes);
  const ranges: PartRange[] = [];
  for (let index = 0; index < count; index += 1) {
    const start = index * partSizeBytes;
    const end = Math.min(sizeBytes, start + partSizeBytes);
    ranges.push({ partNumber: index + 1, start, end });
  }
  return ranges;
}

export function missingPartNumbers(
  partsCount: number,
  uploadedParts: number[],
): number[] {
  const uploaded = new Set(
    uploadedParts.filter((part) => part >= 1 && part <= partsCount),
  );
  const missing: number[] = [];
  for (let partNumber = 1; partNumber <= partsCount; partNumber += 1) {
    if (!uploaded.has(partNumber)) missing.push(partNumber);
  }
  return missing;
}

export function partSizeForRange(
  range: PartRange,
  partSizeBytes: number,
  partsCount: number,
): number {
  if (range.partNumber === partsCount) {
    return range.end - range.start;
  }
  return Math.min(partSizeBytes, range.end - range.start);
}

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "";
  return filename.slice(dot + 1).toLowerCase();
}

export function validateFileForUpload(file: File): void {
  if (
    !(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(
      extensionOf(file.name),
    )
  ) {
    throw new ApiClientError("INVALID_AUDIO", fa.errors.invalidAudio);
  }
  if (file.size <= 0) {
    throw new ApiClientError("INVALID_AUDIO", fa.errors.invalidAudio);
  }
  if (file.size > 2_000_000_000) {
    throw new ApiClientError("AUDIO_TOO_LARGE", fa.errors.audioTooLarge);
  }
}

export async function fetchAudioState(lectureId: string): Promise<AudioState> {
  return apiGet<AudioState>(`/api/v1/lectures/${lectureId}/audio`);
}

export async function createUploadIntent(
  lectureId: string,
  file: File,
): Promise<UploadIntent> {
  const result = await apiPost<{ upload: UploadIntent }>(
    `/api/v1/lectures/${lectureId}/audio`,
    {
      filename: file.name,
      sizeBytes: file.size,
    },
  );
  return result.upload;
}

function putPart(
  url: string,
  blob: Blob,
  partNumber: number,
  onLoaded: (loaded: number) => void,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.responseType = "text";
    const abort = (): void => {
      xhr.abort();
    };
    if (signal) {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      signal.addEventListener("abort", abort, { once: true });
    }
    const cleanup = (): void => {
      signal?.removeEventListener("abort", abort);
    };
    xhr.upload.onprogress = (event) => {
      onLoaded(event.loaded);
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        onLoaded(blob.size);
        resolve();
        return;
      }
      reject(
        new ApiClientError("UPLOAD_PART_FAILED", fa.lecture.upload.failed, {
          part: String(partNumber),
          status: String(xhr.status),
        }),
      );
    };
    xhr.onerror = () => {
      cleanup();
      reject(new ApiClientError("OFFLINE", fa.errors.networkInterrupted));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    xhr.send(blob);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function putPartWithRetry(
  url: string,
  blob: Blob,
  partNumber: number,
  onLoaded: (loaded: number) => void,
  callbacks: UploadCallbacks,
): Promise<void> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= MAX_PART_RETRIES; attempt += 1) {
    try {
      await putPart(url, blob, partNumber, onLoaded, callbacks.signal);
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
      lastError =
        error instanceof Error
          ? error
          : new ApiClientError("INTERNAL", fa.lecture.upload.failed);
      if (attempt < MAX_PART_RETRIES) {
        callbacks.onRetry?.(partNumber);
        await delay(500 * attempt);
      }
    }
  }
  throw lastError ?? new ApiClientError("INTERNAL", fa.lecture.upload.failed);
}

async function signedPartUrls(
  lectureId: string,
  audioFileId: string,
  partNumbers: number[],
): Promise<Map<number, string>> {
  const urls = new Map<number, string>();
  for (let index = 0; index < partNumbers.length; index += SIGN_BATCH_SIZE) {
    const batch = partNumbers.slice(index, index + SIGN_BATCH_SIZE);
    const response = await apiPost<{
      parts: { partNumber: number; url: string }[];
    }>(`/api/v1/lectures/${lectureId}/audio/${audioFileId}/parts`, {
      partNumbers: batch,
    });
    for (const part of response.parts) {
      urls.set(part.partNumber, part.url);
    }
  }
  return urls;
}

async function uploadMissingParts(
  lectureId: string,
  file: File,
  pending: PendingUpload,
  missing: number[],
  callbacks: UploadCallbacks,
): Promise<void> {
  if (missing.length === 0) return;
  const ranges = new Map(
    partRanges(file.size, pending.partSizeBytes).map((range) => [
      range.partNumber,
      range,
    ]),
  );
  const signed = await signedPartUrls(lectureId, pending.audioFileId, missing);

  const loadedByPart = new Map<number, number>();
  const uploadedSet = new Set(pending.uploadedParts);
  for (let partNumber = 1; partNumber <= pending.partsCount; partNumber += 1) {
    if (uploadedSet.has(partNumber)) {
      const range = ranges.get(partNumber);
      if (range) loadedByPart.set(partNumber, range.end - range.start);
    } else {
      loadedByPart.set(partNumber, 0);
    }
  }
  const report = (): void => {
    if (!callbacks.onProgress || file.size <= 0) return;
    let loaded = 0;
    for (const value of loadedByPart.values()) loaded += value;
    const percent = Math.min(99, Math.floor((loaded / file.size) * 100));
    callbacks.onProgress(percent);
  };
  report();

  const queue = [...missing];
  const worker = async (): Promise<void> => {
    for (;;) {
      const partNumber = queue.shift();
      if (partNumber === undefined) return;
      const range = ranges.get(partNumber);
      const url = signed.get(partNumber);
      if (!range || !url) {
        throw new ApiClientError("UPLOAD_NOT_FOUND", fa.errors.uploadNotFound);
      }
      const blob = file.slice(range.start, range.end);
      await putPartWithRetry(
        url,
        blob,
        partNumber,
        (loaded) => {
          loadedByPart.set(partNumber, Math.min(loaded, blob.size));
          report();
        },
        callbacks,
      );
      loadedByPart.set(partNumber, blob.size);
      report();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PART_CONCURRENCY, missing.length) }, () =>
      worker(),
    ),
  );
}

async function completeUpload(
  lectureId: string,
  audioFileId: string,
): Promise<UploadResult> {
  return apiPost<UploadResult>(
    `/api/v1/lectures/${lectureId}/audio/${audioFileId}/complete`,
    {},
  );
}

/**
 * Upload (or resume) one audio file as multipart parts and complete the upload.
 * When a pending upload exists, the caller must pass the same file (name and
 * size) so only missing parts are uploaded. The server remains the source of
 * truth for uploaded parts; retrying after a network loss is safe.
 */
export async function uploadLectureAudio(
  lectureId: string,
  file: File,
  existingPending: PendingUpload | null,
  callbacks: UploadCallbacks = {},
): Promise<UploadResult> {
  validateFileForUpload(file);
  let pending = existingPending;
  if (pending) {
    if (
      pending.originalFilename !== file.name ||
      pending.sizeBytes !== file.size
    ) {
      throw new ApiClientError("UPLOAD_MISMATCH", fa.lecture.upload.mismatch);
    }
  } else {
    const intent = await createUploadIntent(lectureId, file);
    pending = {
      audioFileId: intent.audioFileId,
      originalFilename: file.name,
      sizeBytes: file.size,
      partSizeBytes: intent.partSizeBytes,
      partsCount: intent.partsCount,
      uploadedParts: [],
    };
  }

  callbacks.onProgress?.(0);
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const status = await apiGet<{
      uploadedPartNumbers: number[];
      missingPartNumbers: number[];
    }>(`/api/v1/lectures/${lectureId}/audio/${pending.audioFileId}/parts`);
    const missing =
      status.missingPartNumbers.length > 0
        ? status.missingPartNumbers
        : missingPartNumbers(pending.partsCount, status.uploadedPartNumbers);
    await uploadMissingParts(
      lectureId,
      file,
      { ...pending, uploadedParts: status.uploadedPartNumbers },
      missing,
      callbacks,
    );
    callbacks.onProgress?.(100);
    try {
      return await completeUpload(lectureId, pending.audioFileId);
    } catch (error) {
      lastError =
        error instanceof Error
          ? error
          : new ApiClientError("INTERNAL", fa.lecture.upload.failed);
      if (
        error instanceof ApiClientError &&
        (error.code === "VALIDATION_FAILED" ||
          error.code === "UPLOAD_NOT_FOUND") &&
        attempt < 2
      ) {
        // A part may not have been visible to the server yet; re-list and retry.
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new ApiClientError("INTERNAL", fa.lecture.upload.failed);
}

export async function abortPendingUpload(
  lectureId: string,
  audioFileId: string,
): Promise<void> {
  await apiDelete<{ deleted: boolean }>(
    `/api/v1/lectures/${lectureId}/audio/${audioFileId}`,
  );
}
