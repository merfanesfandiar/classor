import { execFile, spawn } from "node:child_process";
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

const KNOWN_PROBE_ERRORS = new Set([
  "no_audio_stream",
  "invalid_duration",
  "too_long",
  "corrupt_or_not_audio",
]);

export interface AudioProbeResult {
  durationMs: number;
  mimeType: string;
  codec: string;
  formatName: string;
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  duration?: string;
}

interface ProbeData {
  format?: { duration?: string; format_name?: string };
  streams?: ProbeStream[];
}

function positiveSeconds(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Containers such as streamed WebM (MediaRecorder output) have no duration in
 * their header, so ffprobe reports it as absent/"N/A". Prefer header duration,
 * then the audio stream's duration, before falling back to packet timestamps.
 */
function declaredDurationSeconds(data: ProbeData): number | null {
  const formatDuration = positiveSeconds(data.format?.duration);
  if (formatDuration !== null) return formatDuration;
  const audioStream = data.streams?.find(
    (stream) => stream.codec_type === "audio",
  );
  return positiveSeconds(audioStream?.duration);
}

/**
 * Derive the timeline end from packet timestamps when headers carry no
 * duration. Output is streamed line-by-line so long lectures never buffer the
 * whole packet list in memory, and scanning stops early past the limit.
 */
function scanPacketTimeline(
  path: string,
  maxDurationSeconds: number,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-select_streams",
        "a:0",
        "-show_entries",
        "packet=pts_time,duration_time",
        "-of",
        "csv=p=0",
        path,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let maxEnd = 0;
    let pending = "";
    let settled = false;
    let tooLong = false;

    const finish = (error: Error | null, duration = maxEnd): void => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(duration);
    };

    const consumeLine = (line: string): boolean => {
      const [ptsRaw, durationRaw] = line.trim().split(",");
      const pts = Number(ptsRaw);
      if (!Number.isFinite(pts)) return tooLong;
      const packetDuration = Number(durationRaw ?? "");
      const end =
        Math.max(0, pts) +
        (Number.isFinite(packetDuration) ? Math.max(0, packetDuration) : 0);
      if (end > maxEnd) maxEnd = end;
      if (maxEnd > maxDurationSeconds && !tooLong) {
        tooLong = true;
        child.kill("SIGKILL");
      }
      return tooLong;
    };

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      pending += chunk;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (consumeLine(line)) break;
      }
    });
    child.on("error", () => {
      finish(new Error("corrupt_or_not_audio"));
    });
    child.on("close", (code) => {
      if (tooLong || (pending.length > 0 && consumeLine(pending))) {
        finish(new Error("too_long"));
        return;
      }
      if (code !== 0) {
        finish(new Error("corrupt_or_not_audio"));
        return;
      }
      if (maxEnd <= 0) {
        finish(new Error("invalid_duration"));
        return;
      }
      finish(null);
    });
  });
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
    const data = JSON.parse(stdout) as ProbeData;
    const audioStream = data.streams?.find(
      (stream) => stream.codec_type === "audio",
    );
    if (!audioStream) throw new Error("no_audio_stream");

    const durationSeconds =
      declaredDurationSeconds(data) ??
      (await scanPacketTimeline(path, maxDurationSeconds));
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new Error("invalid_duration");
    }
    if (durationSeconds > maxDurationSeconds) throw new Error("too_long");

    const codec = audioStream.codec_name ?? "unknown";
    return {
      durationMs: Math.round(durationSeconds * 1000),
      mimeType: `audio/${codec}`,
      codec,
      formatName: data.format?.format_name ?? "unknown",
    };
  } catch (error) {
    if (error instanceof Error && KNOWN_PROBE_ERRORS.has(error.message)) {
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
