import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NotesApiError,
  errorMessage,
  parseEditResponse,
  parseGenerateResponse,
  parseSectionResponse,
  parseVersionDetail,
  parseVersionList,
  readApiJson,
} from "./api";

const VALID_DIR = join(
  process.cwd(),
  "..",
  "..",
  "tests",
  "fixtures",
  "notes",
  "valid",
);

function readFixture(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(VALID_DIR, `${name}.json`), "utf8"),
  ) as Record<string, unknown>;
}

const NOTE = {
  id: "note-1",
  lectureSessionId: "lecture-1",
  title: "جلسهٔ اول",
  currentVersionId: "version-1",
  createdAt: "2026-01-01T10:00:00.000Z",
  updatedAt: "2026-01-01T10:00:00.000Z",
};

const VERSION = {
  id: "version-1",
  noteId: "note-1",
  versionNumber: 1,
  document: {},
  metadata: {},
  createdAt: "2026-01-01T10:00:00.000Z",
};

const DOCUMENT = readFixture("01-data-structures");

describe("readApiJson", () => {
  it("returns the parsed body on success", async () => {
    const response = new Response(JSON.stringify({ ok: true }), {
      status: 200,
    });
    await expect(readApiJson(response)).resolves.toEqual({ ok: true });
  });

  it("maps a structured API error to a NotesApiError with its Persian message", async () => {
    const response = new Response(
      JSON.stringify({
        error: {
          code: "CONSENT_REQUIRED",
          message: "پیام سرور",
          requestId: "req-1",
        },
      }),
      { status: 400 },
    );
    const error = await readApiJson(response).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(NotesApiError);
    expect((error as NotesApiError).code).toBe("CONSENT_REQUIRED");
    expect((error as NotesApiError).message).toBe("پیام سرور");
  });

  it("falls back to a generic message for non-JSON failures", async () => {
    const response = new Response("<html>bad gateway</html>", {
      status: 502,
    });
    const error = await readApiJson(response).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(NotesApiError);
    expect((error as NotesApiError).code).toBe("INTERNAL");
    expect(errorMessage(error)).toBe(
      "مشکلی از سمت ما پیش آمد. کمی بعد دوباره تلاش کن.",
    );
  });
});

describe("response parsers", () => {
  it("accepts a valid generation response and rejects an invalid block", () => {
    const good = parseGenerateResponse({
      note: NOTE,
      version: VERSION,
      document: DOCUMENT,
      run: null,
      warnings: ["coverage_gap"],
      coverageRatio: 0.8,
      addedRatio: 0.1,
    });
    expect(good.document.blocks.length).toBeGreaterThan(0);

    const bad = {
      ...DOCUMENT,
      blocks: [{ id: "x", type: "unknown", origin: "lecture" }],
    };
    expect(() =>
      parseGenerateResponse({
        note: NOTE,
        version: VERSION,
        document: bad,
        run: null,
        warnings: [],
        coverageRatio: 1,
        addedRatio: 0,
      }),
    ).toThrow(NotesApiError);
  });

  it("parses section, edit, version-list and version-detail payloads", () => {
    expect(
      parseSectionResponse({
        note: NOTE,
        version: VERSION,
        document: DOCUMENT,
        warnings: [],
      }).document.version,
    ).toBe(1);
    expect(
      parseEditResponse({ note: NOTE, version: VERSION, document: DOCUMENT })
        .version.versionNumber,
    ).toBe(1);
    expect(
      parseVersionList({
        currentVersionId: "version-1",
        versions: [
          {
            id: "version-1",
            versionNumber: 1,
            createdAt: "2026-01-01T10:00:00.000Z",
            metadata: { operation: "generation" },
          },
        ],
      }).versions,
    ).toHaveLength(1);
    expect(
      parseVersionDetail({ version: VERSION, document: DOCUMENT }).document
        .version,
    ).toBe(1);
  });
});
