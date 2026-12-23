import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getEnv } from "@/env";

const execFileAsync = promisify(execFile);

const ALLOWED_EXTENSIONS = new Set([
  "m4a",
  "mp3",
  "wav",
  "ogg",
  "webm",
  "aac",
  "mp4",
  "flac",
]);

export interface AudioProbeResult {
  durationMs: number;
  mimeType: string;
  codec: string;
  formatName: string;
}

interface ProbeData {
  format?: { duration?: string; format_name?: string };
  streams?: Array<{ codec_type?: string; codec_name?: string }>;
}

function parseProbe(
  data: ProbeData,
  maxDurationSeconds: number,
): AudioProbeResult {
  const audioStream = data.streams?.find((s) => s.codec_type === "audio");
  if (!audioStream) throw new Error("no_audio_stream");
  const duration = parseFloat(data.format?.duration ?? "0");
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("invalid_duration");
  }
  if (duration > maxDurationSeconds) throw new Error("too_long");
  const codec = audioStream.codec_name ?? "unknown";
  return {
    durationMs: Math.round(duration * 1000),
    mimeType: `audio/${codec}`,
    codec,
    formatName: data.format?.format_name ?? "unknown",
  };
}

async function runProbe(
  path: string,
  maxDurationSeconds: number,
): Promise<AudioProbeResult> {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      path,
    ]);
    return parseProbe(JSON.parse(stdout) as ProbeData, maxDurationSeconds);
  } catch (error) {
    if (
      error instanceof Error &&
      ["no_audio_stream", "invalid_duration", "too_long"].includes(
        error.message,
      )
    ) {
      throw error;
    }
    throw new Error("corrupt_or_not_audio");
  }
}

/** Validate audio by content using ffprobe. Rejects corrupt/non-audio files. */
export async function probeAudio(buffer: Buffer): Promise<AudioProbeResult> {
  const tempPath = join(tmpdir(), `probe-${randomBytes(8).toString("hex")}`);
  await writeFile(tempPath, buffer);
  try {
    return await runProbe(tempPath, getEnv().UPLOAD_MAX_DURATION_SECONDS);
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

/** Validate a downloaded object without loading the whole lecture into memory. */
export async function probeAudioFile(path: string): Promise<AudioProbeResult> {
  return runProbe(path, getEnv().UPLOAD_MAX_DURATION_SECONDS);
}

export function extensionFromFilename(filename: string): string {
  const parts = filename.split(".");
  return parts.length > 1 ? (parts.pop() ?? "").toLowerCase() : "";
}

export function isAllowedExtension(ext: string): boolean {
  return ALLOWED_EXTENSIONS.has(ext);
}
