import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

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
const MAX_DURATION_SECONDS = 10800; // 3 hours

export interface AudioProbeResult {
  durationMs: number;
  mimeType: string;
  codec: string;
}

/** Validate audio by content using ffprobe. Rejects corrupt/non-audio files. */
export async function probeAudio(buffer: Buffer): Promise<AudioProbeResult> {
  const tempPath = join(tmpdir(), `probe-${randomBytes(8).toString("hex")}`);
  await writeFile(tempPath, buffer);
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      tempPath,
    ]);
    const data = JSON.parse(stdout) as {
      format?: { duration?: string; format_name?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string }>;
    };
    const audioStream = data.streams?.find((s) => s.codec_type === "audio");
    if (!audioStream) {
      throw new Error("no_audio_stream");
    }
    const duration = parseFloat(data.format?.duration ?? "0");
    if (duration <= 0) {
      throw new Error("invalid_duration");
    }
    if (duration > MAX_DURATION_SECONDS) {
      throw new Error("too_long");
    }
    return {
      durationMs: Math.round(duration * 1000),
      mimeType: `audio/${audioStream.codec_name ?? "unknown"}`,
      codec: audioStream.codec_name ?? "unknown",
    };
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
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

export function extensionFromFilename(filename: string): string {
  const parts = filename.split(".");
  return parts.length > 1 ? (parts.pop() ?? "").toLowerCase() : "";
}

export function isAllowedExtension(ext: string): boolean {
  return ALLOWED_EXTENSIONS.has(ext);
}
