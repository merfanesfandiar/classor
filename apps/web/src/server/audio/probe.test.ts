import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { probeAudio, probeAudioFile } from "./probe.ts";

function hasBinary(name: string): boolean {
  const result = spawnSync(name, ["-version"], { stdio: "ignore" });
  return result.status === 0;
}

const hasAudioTools = hasBinary("ffprobe") && hasBinary("ffmpeg");

describe.skipIf(!hasAudioTools)("audio content probe with ffmpeg", () => {
  let workDir: string;
  let streamedWebmPath: string;
  let normalM4aPath: string;
  let corruptPath: string;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "classor-probe-test-"));
    streamedWebmPath = join(workDir, "recording.webm");
    normalM4aPath = join(workDir, "memo.m4a");
    corruptPath = join(workDir, "not-audio.m4a");

    // Writing WebM to a non-seekable stdout omits the duration/cues header,
    // matching what MediaRecorder produces in the browser.
    const webm = spawnSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1.3",
        "-c:a",
        "libopus",
        "-f",
        "webm",
        "-",
      ],
      { maxBuffer: 20 * 1024 * 1024 },
    );
    if (webm.status !== 0 || webm.stdout.length === 0) {
      throw new Error("failed to generate streamed WebM fixture");
    }
    await writeFile(streamedWebmPath, webm.stdout);

    const m4a = spawnSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1.2",
        "-c:a",
        "aac",
        normalM4aPath,
      ],
      { encoding: "utf8" },
    );
    if (m4a.status !== 0) {
      throw new Error("failed to generate M4A fixture");
    }
    await writeFile(corruptPath, "this is not an audio file");
  });

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("accepts normal container audio using its header duration", async () => {
    const result = await probeAudioFile(normalM4aPath);
    expect(result.codec).toBe("aac");
    expect(result.formatName).not.toBe("unknown");
    expect(result.durationMs).toBeGreaterThanOrEqual(1100);
    expect(result.durationMs).toBeLessThanOrEqual(1400);
  });

  it("derives duration from packets for streamed WebM without header duration", async () => {
    const rawDuration = spawnSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        streamedWebmPath,
      ],
      { encoding: "utf8" },
    );
    expect(rawDuration.stdout.trim()).toBe("N/A");

    const result = await probeAudioFile(streamedWebmPath);
    expect(result.codec).toBe("opus");
    expect(result.formatName).toContain("webm");
    expect(result.durationMs).toBeGreaterThanOrEqual(1250);
    expect(result.durationMs).toBeLessThanOrEqual(1400);

    const fromBuffer = await probeAudio(await readFile(streamedWebmPath));
    expect(fromBuffer.durationMs).toBe(result.durationMs);
  });

  it("rejects non-audio content", async () => {
    await expect(probeAudioFile(corruptPath)).rejects.toThrow(
      "corrupt_or_not_audio",
    );
    await expect(probeAudio(Buffer.from("not audio"))).rejects.toThrow(
      "corrupt_or_not_audio",
    );
  });
});
