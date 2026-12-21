import {
  block,
  noteDocument,
  type Block,
  type NoteDocument,
} from "@/lib/note-schema";
import { AppError } from "@/server/api/errors";
import type { TranscriptSegment } from "@/server/data/transcripts";

/**
 * Pure note-document transformations.
 *
 * Every operation returns a brand-new document validated against the Zod
 * mirror; the DB stores immutable versions, so helpers here never mutate
 * their input. No DB or network access, easy to unit-test.
 */

export function flattenBlocks(blocks: Block[]): Block[] {
  const result: Block[] = [];
  for (const item of blocks) {
    result.push(item);
    if (item.type === "list") result.push(...flattenBlocks(item.items));
    if (item.type === "collapsibleDetails") {
      result.push(...flattenBlocks(item.content));
    }
  }
  return result;
}

export function findBlock(blocks: Block[], blockId: string): Block | null {
  for (const item of blocks) {
    if (item.id === blockId) return item;
    if (item.type === "list") {
      const nested = findBlock(item.items, blockId);
      if (nested) return nested;
    }
    if (item.type === "collapsibleDetails") {
      const nested = findBlock(item.content, blockId);
      if (nested) return nested;
    }
  }
  return null;
}

/** Replace a block by id (recursively). Returns null when the id is absent. */
export function replaceBlock(
  blocks: Block[],
  replacement: Block,
): Block[] | null {
  const state = { found: false };

  function visit(items: Block[]): Block[] {
    const next: Block[] = [];
    for (const item of items) {
      if (item.id === replacement.id) {
        next.push(replacement);
        state.found = true;
        continue;
      }
      if (item.type === "list") {
        const children = visit(item.items);
        next.push({ ...item, items: children });
        continue;
      }
      if (item.type === "collapsibleDetails") {
        const children = visit(item.content);
        next.push({ ...item, content: children });
        continue;
      }
      next.push(item);
    }
    return next;
  }

  const result = visit(blocks);
  return state.found ? result : null;
}

export interface SectionRange {
  headingId: string;
  headingLevel: number;
  startIndex: number;
  endIndex: number; // exclusive
}

/**
 * A section starts at a top-level heading and ends before the next top-level
 * heading of the same or a higher level (or at the end of the document).
 */
export function findSection(
  blocks: Block[],
  headingId: string,
): SectionRange | null {
  const startIndex = blocks.findIndex(
    (item) => item.id === headingId && item.type === "heading",
  );
  if (startIndex === -1) return null;
  const heading = blocks[startIndex];
  if (heading?.type !== "heading") return null;
  let endIndex = blocks.length;
  for (let index = startIndex + 1; index < blocks.length; index += 1) {
    const candidate = blocks[index];
    if (candidate?.type === "heading" && candidate.level <= heading.level) {
      endIndex = index;
      break;
    }
  }
  return {
    headingId,
    headingLevel: heading.level,
    startIndex,
    endIndex,
  };
}

export function collectBlockIds(blocks: Block[]): Set<string> {
  return new Set(flattenBlocks(blocks).map((item) => item.id));
}

function renameConflictingIds(
  blocks: Block[],
  taken: Set<string>,
): { blocks: Block[]; ids: string[] } {
  const ids: string[] = [];
  function uniquify(item: Block): Block {
    let id = item.id;
    let counter = 0;
    while (taken.has(id)) {
      counter += 1;
      id = `${item.id}-r${String(counter)}`;
    }
    taken.add(id);
    ids.push(id);
    if (item.type === "list") {
      return { ...item, id, items: item.items.map(uniquify) };
    }
    if (item.type === "collapsibleDetails") {
      return { ...item, id, content: item.content.map(uniquify) };
    }
    return { ...item, id };
  }
  return { blocks: blocks.map(uniquify), ids };
}

export interface RegenerateSectionResult {
  document: NoteDocument;
  removedBlockIds: string[];
}

/**
 * Replace one section with freshly generated blocks.
 *
 * If the section contains user edits they are only overwritten after explicit
 * confirmation (`confirmOverwriteEdits`); otherwise the request fails so no
 * edit is lost silently. History is immutable — the caller stores the result
 * as a new version.
 */
export function regenerateSectionDocument(
  document: NoteDocument,
  headingId: string,
  generatedBlocks: Block[],
  confirmOverwriteEdits: boolean,
): RegenerateSectionResult {
  const section = findSection(document.blocks, headingId);
  if (!section) throw new AppError("SECTION_NOT_FOUND");
  const currentSection = document.blocks.slice(
    section.startIndex,
    section.endIndex,
  );
  const editedBlocks = flattenBlocks(currentSection).filter(
    (item) => item.editedByUser,
  );
  if (editedBlocks.length > 0 && !confirmOverwriteEdits) {
    throw new AppError("CONFIRM_OVERWRITE_EDITS");
  }

  const before = document.blocks.slice(0, section.startIndex);
  const after = document.blocks.slice(section.endIndex);
  const outsideIds = collectBlockIds([...before, ...after]);
  const taken = new Set(outsideIds);
  const renamed = renameConflictingIds(generatedBlocks, taken);
  const candidate: NoteDocument = {
    ...document,
    blocks: [...before, ...renamed.blocks, ...after],
  };
  return {
    document: noteDocument.parse(candidate),
    removedBlockIds: flattenBlocks(currentSection).map((item) => item.id),
  };
}

export function validateEditedBlock(raw: unknown, expectedId: string): Block {
  const parsed = block.safeParse(raw);
  if (!parsed.success || parsed.data.id !== expectedId) {
    throw new AppError("VALIDATION_FAILED");
  }
  return { ...parsed.data, editedByUser: true };
}

export function editBlockDocument(
  document: NoteDocument,
  blockId: string,
  rawBlock: unknown,
): NoteDocument {
  const replacement = validateEditedBlock(rawBlock, blockId);
  const blocks = replaceBlock(document.blocks, replacement);
  if (!blocks) throw new AppError("BLOCK_NOT_FOUND");
  return noteDocument.parse({ ...document, blocks });
}

export function appendBlocksToDocument(
  document: NoteDocument,
  generatedBlocks: Block[],
): NoteDocument {
  const taken = collectBlockIds(document.blocks);
  const renamed = renameConflictingIds(generatedBlocks, taken);
  return noteDocument.parse({
    ...document,
    blocks: [...document.blocks, ...renamed.blocks],
  });
}

export interface PositionedSegment {
  segment: TranscriptSegment;
  position: number;
}

/**
 * Pick the transcript segments a section's blocks cite. Indexes refer to
 * positions in the ordered corrected transcript passed to generation; when a
 * section has no indexable refs we fall back to its time range.
 */
export function selectSectionSegments(
  document: NoteDocument,
  sectionId: string,
  segments: TranscriptSegment[],
): PositionedSegment[] {
  const section = findSection(document.blocks, sectionId);
  if (!section) throw new AppError("SECTION_NOT_FOUND");
  if (segments.length === 0) throw new AppError("TRANSCRIPT_NOT_READY");
  const sectionBlocks = document.blocks.slice(
    section.startIndex,
    section.endIndex,
  );
  const indexes = new Set<number>();
  let minStart = Number.POSITIVE_INFINITY;
  let maxEnd = Number.NEGATIVE_INFINITY;
  for (const item of flattenBlocks(sectionBlocks)) {
    for (const ref of item.sourceRefs) {
      for (const index of ref.segmentIndexes) indexes.add(index);
      minStart = Math.min(minStart, ref.startMs);
      maxEnd = Math.max(maxEnd, ref.endMs);
    }
  }
  const byIndex = segments
    .map((segment, position) => ({ segment, position }))
    .filter((entry) => indexes.has(entry.position));
  if (byIndex.length > 0) return byIndex;
  const byTime = segments
    .map((segment, position) => ({ segment, position }))
    .filter(
      (entry) =>
        entry.segment.endMs > minStart && entry.segment.startMs < maxEnd,
    );
  if (byTime.length === 0) throw new AppError("SECTION_NOT_FOUND");
  return byTime;
}
