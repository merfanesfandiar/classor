import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noteDocument, type Block, type NoteDocument } from "@/lib/note-schema";
import {
  appendBlocksToDocument,
  editBlockDocument,
  findSection,
  regenerateSectionDocument,
  replaceBlock,
  selectSectionSegments,
} from "./document";
import { AppError } from "@/server/api/errors";

function fixture(): NoteDocument {
  const raw: unknown = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        "..",
        "..",
        "tests",
        "fixtures",
        "notes",
        "valid",
        "01-data-structures.json",
      ),
      "utf8",
    ),
  );
  return noteDocument.parse(raw);
}

function withTwoSections(): NoteDocument {
  const doc = fixture();
  const first = doc.blocks[0];
  if (!first) throw new Error("fixture is empty");
  const secondHeading: Block = {
    ...first,
    id: "h2",
    type: "heading",
    level: 1,
    text: "بخش دوم",
  };
  return noteDocument.parse({
    ...doc,
    blocks: [first, secondHeading, ...doc.blocks.slice(1)],
  });
}

describe("note document helpers", () => {
  it("finds a heading section until the next same-level heading", () => {
    const doc = withTwoSections();
    const first = findSection(doc.blocks, "b1");
    expect(first).toMatchObject({ startIndex: 0, endIndex: 1 });
    const second = findSection(doc.blocks, "h2");
    expect(second).toMatchObject({
      startIndex: 1,
      endIndex: doc.blocks.length,
    });
    expect(findSection(doc.blocks, "b2")).toBeNull();
  });

  it("replaces a nested or top-level block and flags edits", () => {
    const doc = fixture();
    const first = doc.blocks[0];
    if (!first) throw new Error("fixture is empty");
    expect(replaceBlock(doc.blocks, { ...first, id: "missing" })).toBeNull();

    const target = doc.blocks[1];
    if (!target || target.type !== "paragraph") throw new Error("no paragraph");
    const edited = editBlockDocument(doc, target.id, {
      ...target,
      editedByUser: false,
      inlines: [{ type: "text", text: "تازه" }],
    });
    expect(edited.blocks[1]?.editedByUser).toBe(true);
    expect(doc.blocks[1]?.editedByUser).toBe(false);
  });

  it("renames conflicting generated block ids", () => {
    const doc = fixture();
    const incoming: Block[] = [
      {
        id: "b1",
        type: "divider",
        origin: "lecture",
        sourceRefs: [],
        uncertain: false,
        editedByUser: false,
      },
    ];
    const result = appendBlocksToDocument(doc, incoming);
    expect(result.blocks[result.blocks.length - 1]?.id).toBe("b1-r1");
    expect(result.blocks).toHaveLength(doc.blocks.length + 1);
  });

  it("requires explicit confirmation to overwrite edits in a section", () => {
    const doc = withTwoSections();
    const target = doc.blocks[0];
    if (!target || target.type !== "heading") throw new Error("missing target");
    const edited = editBlockDocument(doc, target.id, {
      ...target,
      editedByUser: false,
      text: "تیتر ویرایش‌شده",
    });
    const generated: Block[] = [
      {
        id: "fresh",
        type: "divider",
        origin: "lecture",
        sourceRefs: [],
        uncertain: false,
        editedByUser: false,
      },
    ];
    expect(() =>
      regenerateSectionDocument(edited, "b1", generated, false),
    ).toThrow(AppError);
    const result = regenerateSectionDocument(edited, "b1", generated, true);
    expect(result.document.blocks.map((item) => item.id).slice(0, 2)).toEqual([
      "fresh",
      "h2",
    ]);
  });

  it("selects transcript segments from section source refs with fallback", () => {
    const doc = withTwoSections();
    const segments = [0, 1, 2].map((index) => ({
      id: `s${String(index)}`,
      transcriptId: "t",
      segmentIndex: index,
      startMs: index * 3000,
      endMs: (index + 1) * 3000,
      text: `متن ${String(index)}`,
      confidence: null,
      edited: false,
      uncertain: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const selected = selectSectionSegments(doc, "b1", segments);
    expect(selected.length).toBeGreaterThan(0);
    expect(selected[0]?.position).toBe(0);
    expect(() => selectSectionSegments(doc, "h2", [])).toThrow(AppError);
  });
});
