import { describe, expect, it } from "vitest";
import type { Block } from "@/lib/note-schema";
import { hasUserEdits } from "./document-utils";
import { faDateTime, faNumber, faPercent, faSeconds } from "./format";

const base = {
  origin: "lecture" as const,
  sourceRefs: [],
  uncertain: false,
  editedByUser: false,
};

describe("hasUserEdits", () => {
  it("is false when no block is edited", () => {
    const blocks: Block[] = [
      { ...base, id: "h", type: "heading", level: 1, text: "تیتر" },
    ];
    expect(hasUserEdits(blocks)).toBe(false);
  });

  it("finds edits nested in lists and collapsible details", () => {
    const inList: Block[] = [
      {
        ...base,
        id: "l",
        type: "list",
        ordered: false,
        items: [
          {
            ...base,
            id: "li",
            type: "paragraph",
            inlines: [{ type: "text", text: "متن" }],
            editedByUser: true,
          },
        ],
      },
    ];
    const inDetails: Block[] = [
      {
        ...base,
        id: "d",
        type: "collapsibleDetails",
        summary: "بازشو",
        content: [
          {
            ...base,
            id: "c",
            type: "callout",
            variant: "tip",
            text: "x",
            editedByUser: true,
          },
        ],
      },
    ];
    expect(hasUserEdits(inList)).toBe(true);
    expect(hasUserEdits(inDetails)).toBe(true);
  });
});

describe("Persian presentation formatting", () => {
  it("uses Persian digits", () => {
    expect(faNumber(12)).toBe("۱۲");
    expect(faSeconds(12400)).toBe("۱۲");
    expect(faPercent(0.5)).toBe("۵۰٪");
    expect(faPercent(2)).toBe("۱۰۰٪");
  });

  it("returns the input when a date is unparseable", () => {
    expect(faDateTime("not-a-date")).toBe("not-a-date");
  });
});
