import { describe, expect, it } from "vitest";
import {
  extensionOf,
  missingPartNumbers,
  partRanges,
  partSizeForRange,
  validateFileForUpload,
} from "./upload-client";
import { ApiClientError } from "@/lib/api-client";
import { parseMisTranscriptions } from "@/lib/glossary-text";
import { formatBytes, formatClock, formatNumber } from "./format";

describe("upload part helpers", () => {
  it("splits a file into contiguous byte ranges", () => {
    expect(partRanges(10, 4)).toEqual([
      { partNumber: 1, start: 0, end: 4 },
      { partNumber: 2, start: 4, end: 8 },
      { partNumber: 3, start: 8, end: 10 },
    ]);
    expect(partRanges(8, 4)).toHaveLength(2);
    expect(partRanges(0, 4)).toEqual([]);
    expect(partRanges(10, 0)).toEqual([]);
  });

  it("computes part sizes, with a short final part", () => {
    const ranges = partRanges(10, 4);
    expect(ranges.map((range) => partSizeForRange(range, 4, 3))).toEqual([
      4, 4, 2,
    ]);
  });

  it("finds missing parts and ignores out-of-range or duplicate uploads", () => {
    expect(missingPartNumbers(5, [1, 3])).toEqual([2, 4, 5]);
    expect(missingPartNumbers(5, [1, 1, 2, 3, 4, 5])).toEqual([]);
    expect(missingPartNumbers(3, [0, 9])).toEqual([1, 2, 3]);
    expect(missingPartNumbers(0, [])).toEqual([]);
  });

  it("extracts lowercase extensions safely", () => {
    expect(extensionOf("Lecture.M4A")).toBe("m4a");
    expect(extensionOf("voice memo.ogg")).toBe("ogg");
    expect(extensionOf("noextension")).toBe("");
    expect(extensionOf(".hidden")).toBe("");
    expect(extensionOf("trailing.")).toBe("");
  });
});

describe("validateFileForUpload", () => {
  it("accepts an allowed audio file", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "lecture.m4a");
    expect(() => {
      validateFileForUpload(file);
    }).not.toThrow();
  });

  it("rejects disallowed extensions, empty files and oversized files", () => {
    const invalid = new File([new Uint8Array([1])], "notes.pdf");
    expect(() => {
      validateFileForUpload(invalid);
    }).toThrow(ApiClientError);

    const empty = new File([], "lecture.mp3");
    expect(() => {
      validateFileForUpload(empty);
    }).toThrow(ApiClientError);

    const huge = new File([new Uint8Array([1])], "lecture.wav");
    Object.defineProperty(huge, "size", { value: 2_000_000_001 });
    try {
      validateFileForUpload(huge);
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      expect((error as ApiClientError).code).toBe("AUDIO_TOO_LARGE");
    }
  });
});

describe("glossary input parsing", () => {
  it("splits on Persian, Latin and Arabic commas and new lines", () => {
    expect(parseMisTranscriptions("الف، ب, ج， د\nه")).toEqual([
      "الف",
      "ب",
      "ج",
      "د",
      "ه",
    ]);
  });

  it("trims, drops empty entries and deduplicates preserving order", () => {
    expect(parseMisTranscriptions(" , الف ، ، ب ، الف , ")).toEqual([
      "الف",
      "ب",
    ]);
    expect(parseMisTranscriptions("")).toEqual([]);
  });
});

describe("Persian format helpers", () => {
  it("formats clocks with Persian digits and pads seconds", () => {
    expect(formatClock(0)).toBe("۰:۰۰");
    expect(formatClock(65_000)).toBe("۱:۰۵");
    expect(formatClock(3_725_000)).toBe("۱:۰۲:۰۵");
  });

  it("formats numbers and byte sizes for Persian readers", () => {
    expect(formatNumber(12)).toBe("۱۲");
    expect(formatBytes(512)).toContain("کیلوبایت");
    expect(formatBytes(5 * 1024 * 1024)).toContain("مگابایت");
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toContain("گیگابایت");
    expect(formatBytes(0)).toContain("مگابایت");
  });
});
