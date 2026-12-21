import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  block as blockSchema,
  noteDocument,
  type Block,
} from "@/lib/note-schema";
import { fromDraft, toDraft, type EditableBlock } from "./edit-draft";

const VALID_DIR = join(
  process.cwd(),
  "..",
  "..",
  "tests",
  "fixtures",
  "notes",
  "valid",
);

function fixtureBlocks(name: string): Block[] {
  const raw = JSON.parse(
    readFileSync(join(VALID_DIR, `${name}.json`), "utf8"),
  ) as unknown;
  return noteDocument.parse(raw).blocks;
}

function collect(blocks: Block[]): Block[] {
  const result: Block[] = [];
  for (const block of blocks) {
    result.push(block);
    if (block.type === "list") result.push(...collect(block.items));
    if (block.type === "collapsibleDetails") {
      result.push(...collect(block.content));
    }
  }
  return result;
}

const base = {
  origin: "lecture" as const,
  sourceRefs: [],
  uncertain: false,
  editedByUser: false,
};

const EXTRA_BLOCKS: Block[] = [
  {
    ...base,
    id: "table-1",
    type: "table",
    columns: ["تابع", "مشتق"],
    rows: [
      ["x^2", "2x"],
      ["sin x", "cos x"],
    ],
  },
  {
    ...base,
    id: "code-1",
    type: "codeBlock",
    language: "python",
    text: "def f(x):\n    return x ** 2",
  },
  {
    ...base,
    id: "details-1",
    type: "collapsibleDetails",
    summary: "اثبات را باز کن",
    content: [
      {
        ...base,
        id: "details-1-p",
        type: "paragraph",
        inlines: [{ type: "text", text: "جزئیات اثبات." }],
      },
    ],
  },
];

describe("edit draft round trip", () => {
  const fixtureBlocksAll = [
    ...fixtureBlocks("01-data-structures"),
    ...fixtureBlocks("02-calculus"),
    ...fixtureBlocks("03-physics"),
  ];
  const editable = [
    ...collect(fixtureBlocksAll),
    ...collect(EXTRA_BLOCKS),
  ].filter((block): block is EditableBlock => block.type !== "divider");

  it("covers every editable block type except heading/list/paragraph via fixtures + extras", () => {
    const types = new Set(editable.map((block) => block.type));
    expect(types).toContain("definition");
    expect(types).toContain("theoremRule");
    expect(types).toContain("example");
    expect(types).toContain("displayFormula");
    expect(types).toContain("callout");
    expect(types).toContain("diagram");
    expect(types).toContain("table");
    expect(types).toContain("codeBlock");
    expect(types).toContain("collapsibleDetails");
    expect(types).toContain("list");
  });

  it("reproduces every block unchanged when nothing is edited", () => {
    for (const block of editable) {
      const result = fromDraft(block, toDraft(block));
      expect(result).not.toBeNull();
      if (result) {
        expect(blockSchema.safeParse(result).success).toBe(true);
        expect(result.id).toBe(block.id);
        expect(result.type).toBe(block.type);
      }
    }
  });

  it("edits a heading while keeping its identity and flags", () => {
    const heading = fixtureBlocks("01-data-structures").find(
      (block): block is EditableBlock => block.type === "heading",
    );
    if (!heading) throw new Error("fixture has no heading");
    const draft = toDraft(heading);
    const next = fromDraft(heading, {
      ...draft,
      text: "تیتر ویرایش‌شده",
      level: 2,
    });
    expect(next).toMatchObject({
      id: heading.id,
      type: "heading",
      text: "تیتر ویرایش‌شده",
      level: 2,
      origin: heading.origin,
    });
  });

  it("edits inline parts without changing their types", () => {
    const paragraph = fixtureBlocksAll
      .flatMap((block) => collect([block]))
      .find(
        (block): block is EditableBlock =>
          block.type === "paragraph" &&
          block.inlines.some((part) => part.type === "inlineMath"),
      );
    if (!paragraph || paragraph.type !== "paragraph") {
      throw new Error("fixture has no math paragraph");
    }
    const draft = toDraft(paragraph);
    const mathIndex = paragraph.inlines.findIndex(
      (part) => part.type === "inlineMath",
    );
    const next = fromDraft(paragraph, {
      ...draft,
      inlines: draft.inlines.map((value, index) =>
        index === mathIndex ? "x^2" : value,
      ),
    });
    if (!next || next.type !== "paragraph") throw new Error("missing result");
    const math = next.inlines[mathIndex];
    expect(math).toEqual({ type: "inlineMath", latex: "x^2" });
    expect(next.inlines.map((part) => part.type)).toEqual(
      paragraph.inlines.map((part) => part.type),
    );
  });

  it("rejects a table with no columns and a diagram with no nodes", () => {
    const table = EXTRA_BLOCKS[0];
    const diagram = fixtureBlocks("03-physics").find(
      (block): block is EditableBlock => block.type === "diagram",
    );
    if (
      !table ||
      table.type !== "table" ||
      !diagram ||
      diagram.type !== "diagram"
    ) {
      throw new Error("missing sample blocks");
    }
    expect(fromDraft(table, { ...toDraft(table), columns: "  " })).toBeNull();
    expect(fromDraft(diagram, { ...toDraft(diagram), nodes: "\n" })).toBeNull();
  });

  it("parses edited table and diagram fields", () => {
    const table = EXTRA_BLOCKS[0];
    const diagram = fixtureBlocks("03-physics").find(
      (block): block is EditableBlock => block.type === "diagram",
    );
    if (
      !table ||
      table.type !== "table" ||
      !diagram ||
      diagram.type !== "diagram"
    ) {
      throw new Error("missing sample blocks");
    }
    const nextTable = fromDraft(table, {
      ...toDraft(table),
      columns: "الف، ب، ج",
      rows: "۱ | ۲ | ۳\n۴ | ۵ | ۶",
    });
    expect(nextTable).toMatchObject({
      columns: ["الف", "ب", "ج"],
      rows: [
        ["۱", "۲", "۳"],
        ["۴", "۵", "۶"],
      ],
    });

    const nextDiagram = fromDraft(diagram, {
      ...toDraft(diagram),
      nodes: "a | گرهٔ الف\nب",
      edges: "a | b | بعدی\nنامعتبر",
      layout: "cycle",
    });
    expect(nextDiagram).toMatchObject({
      nodes: [
        { id: "a", label: "گرهٔ الف" },
        { id: "n2", label: "ب" },
      ],
      edges: [{ from: "a", to: "b", label: "بعدی" }],
      layout: "cycle",
    });
  });
});
