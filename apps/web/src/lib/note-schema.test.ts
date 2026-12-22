import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { noteDocument } from "@/lib/note-schema";
import { join } from "node:path";

const VALID_DIR = join(
  process.cwd(),
  "..",
  "..",
  "tests",
  "fixtures",
  "notes",
  "valid",
);
const INVALID_DIR = join(
  process.cwd(),
  "..",
  "..",
  "tests",
  "fixtures",
  "notes",
  "invalid",
);

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("noteDocument schema agreement (Zod mirror)", () => {
  const validFiles = ["01-data-structures", "02-calculus", "03-physics"];
  const invalidFiles = [
    "01-missing-version",
    "02-bad-origin",
    "03-image-block",
  ];

  it.each(validFiles.map((f) => f))("accepts valid fixture %s", (file) => {
    const result = noteDocument.safeParse(
      readJson(`${VALID_DIR}/${file}.json`),
    );
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
  });

  it.each(invalidFiles.map((f) => f))("rejects invalid fixture %s", (file) => {
    const result = noteDocument.safeParse(
      readJson(`${INVALID_DIR}/${file}.json`),
    );
    expect(result.success).toBe(false);
  });

  it("accepts an ISO 8601 timestamp with a UTC offset from the processing service", () => {
    const doc = readJson(`${VALID_DIR}/01-data-structures.json`) as {
      metadata: { createdAt: string };
    };
    doc.metadata.createdAt = "2026-01-01T10:00:00.123456+00:00";
    expect(noteDocument.safeParse(doc).success).toBe(true);
  });
});
