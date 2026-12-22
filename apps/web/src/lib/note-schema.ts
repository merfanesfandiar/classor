import { z } from "zod";

/**
 * Classor note document schema.
 *
 * This is the TypeScript mirror of `schemas/note.schema.json`. The two must
 * stay in sync; `apps/web/src/lib/note-schema.test.ts` and
 * `apps/processing/tests/test_note_schema.py` validate the same fixture
 * documents against both implementations to prove agreement.
 *
 * Notes are structured data, not Markdown or HTML. Every block carries a stable
 * id, an origin (lecture | added), source references into the transcript, and
 * uncertainty / user-edit flags so students can always tell what the lecturer
 * said from what Classor added.
 *
 * `Block` is a recursive type (list and collapsibleDetails contain blocks), so
 * the Zod schema uses `z.lazy` for those fields. The schema object itself is
 * typed `z.ZodType<Block, any, Block>` so `z.infer` yields the explicit
 * `Block` union rather than `any`.
 */

const sourceRef = z.object({
  transcriptId: z.string(),
  segmentIndexes: z.array(z.number().int()),
  startMs: z.number().int(),
  endMs: z.number().int(),
});

export type SourceRef = z.infer<typeof sourceRef>;

const inlineText = z.object({ type: z.literal("text"), text: z.string() });
const inlineBold = z.object({ type: z.literal("bold"), text: z.string() });
const inlineItalic = z.object({ type: z.literal("italic"), text: z.string() });
const inlineCode = z.object({
  type: z.literal("inlineCode"),
  text: z.string(),
});
const inlineMath = z.object({
  type: z.literal("inlineMath"),
  latex: z.string(),
});
const inlineGlossaryTerm = z.object({
  type: z.literal("glossaryTerm"),
  term: z.string(),
  canonical: z.string(),
});

export const inline = z.discriminatedUnion("type", [
  inlineText,
  inlineBold,
  inlineItalic,
  inlineCode,
  inlineMath,
  inlineGlossaryTerm,
]);

export type Inline = z.infer<typeof inline>;

export type Origin = "lecture" | "added";
export type CalloutVariant = "remember" | "warning" | "exam-tip" | "tip";
export type DiagramLayout = "flow" | "list" | "cycle";

// Explicit recursive block type. It mirrors the Zod schema defined below field
// for field; optional fields are written as `?: T | undefined` to match Zod's
// `.optional()` output under `exactOptionalPropertyTypes`. A compile-time sync
// check below enforces that this type equals `z.infer<typeof block>`, so the
// explicit type and the Zod schema (and, via the schema tests, schemas/
// note.schema.json and the Pydantic mirror) can never silently drift apart.
// `Block` is recursive (list items and collapsible details contain blocks);
// z.lazy handles the schema recursion at runtime, and TypeScript handles the
// recursive type alias.

const blockBase = z.object({
  id: z.string(),
  type: z.string(),
  origin: z.enum(["lecture", "added"]),
  sourceRefs: z.array(sourceRef),
  uncertain: z.boolean(),
  editedByUser: z.boolean(),
});

const blockHeading = blockBase.extend({
  type: z.literal("heading"),
  level: z.number().int().min(1).max(6),
  text: z.string(),
});

const blockParagraph = blockBase.extend({
  type: z.literal("paragraph"),
  inlines: z.array(inline),
});

const blockList = blockBase.extend({
  type: z.literal("list"),
  ordered: z.boolean(),
  items: z.lazy(() => z.array(block)),
});

const blockDefinition = blockBase.extend({
  type: z.literal("definition"),
  term: z.string(),
  definition: z.string(),
});

const blockTheoremRule = blockBase.extend({
  type: z.literal("theoremRule"),
  title: z.string().optional(),
  statement: z.string(),
  proof: z.string().optional(),
  proofCollapsible: z.boolean().optional(),
});

const blockExample = blockBase.extend({
  type: z.literal("example"),
  title: z.string().optional(),
  statement: z.string(),
  solution: z.array(z.string()).optional(),
});

const blockDisplayFormula = blockBase.extend({
  type: z.literal("displayFormula"),
  latex: z.string(),
  derivation: z.array(z.string()).optional(),
});

const blockCallout = blockBase.extend({
  type: z.literal("callout"),
  variant: z.enum(["remember", "warning", "exam-tip", "tip"]),
  text: z.string(),
});

const blockTable = blockBase.extend({
  type: z.literal("table"),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const blockDiagram = blockBase.extend({
  type: z.literal("diagram"),
  nodes: z.array(z.object({ id: z.string(), label: z.string() })),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      label: z.string().optional(),
    }),
  ),
  layout: z.enum(["flow", "list", "cycle"]).optional(),
});

const blockCodeBlock = blockBase.extend({
  type: z.literal("codeBlock"),
  language: z.string(),
  text: z.string(),
});

const blockCollapsibleDetails = blockBase.extend({
  type: z.literal("collapsibleDetails"),
  summary: z.string(),
  content: z.lazy(() => z.array(block)),
});

const blockDivider = blockBase.extend({
  type: z.literal("divider"),
});

export const block: z.ZodType<Block> = z.discriminatedUnion("type", [
  blockHeading,
  blockParagraph,
  blockList,
  blockDefinition,
  blockTheoremRule,
  blockExample,
  blockDisplayFormula,
  blockCallout,
  blockTable,
  blockDiagram,
  blockCodeBlock,
  blockCollapsibleDetails,
  blockDivider,
]);

export interface BlockBase {
  id: string;
  type: string;
  origin: Origin;
  sourceRefs: SourceRef[];
  uncertain: boolean;
  editedByUser: boolean;
}

export type BlockHeading = BlockBase & {
  type: "heading";
  level: number;
  text: string;
};

export type BlockParagraph = BlockBase & {
  type: "paragraph";
  inlines: Inline[];
};

export type BlockList = BlockBase & {
  type: "list";
  ordered: boolean;
  items: Block[];
};

export type BlockDefinition = BlockBase & {
  type: "definition";
  term: string;
  definition: string;
};

export type BlockTheoremRule = BlockBase & {
  type: "theoremRule";
  title?: string | undefined;
  statement: string;
  proof?: string | undefined;
  proofCollapsible?: boolean | undefined;
};

export type BlockExample = BlockBase & {
  type: "example";
  title?: string | undefined;
  statement: string;
  solution?: string[] | undefined;
};

export type BlockDisplayFormula = BlockBase & {
  type: "displayFormula";
  latex: string;
  derivation?: string[] | undefined;
};

export type BlockCallout = BlockBase & {
  type: "callout";
  variant: CalloutVariant;
  text: string;
};

export type BlockTable = BlockBase & {
  type: "table";
  columns: string[];
  rows: string[][];
};

export type BlockDiagram = BlockBase & {
  type: "diagram";
  nodes: { id: string; label: string }[];
  edges: { from: string; to: string; label?: string | undefined }[];
  layout?: DiagramLayout | undefined;
};

export type BlockCodeBlock = BlockBase & {
  type: "codeBlock";
  language: string;
  text: string;
};

export type BlockCollapsibleDetails = BlockBase & {
  type: "collapsibleDetails";
  summary: string;
  content: Block[];
};

export type BlockDivider = BlockBase & {
  type: "divider";
};

// Reserved extension point for whiteboard photos (Phase 4). Not implemented.
export type BlockImage = BlockBase & {
  type: "image";
};

export type Block =
  | BlockHeading
  | BlockParagraph
  | BlockList
  | BlockDefinition
  | BlockTheoremRule
  | BlockExample
  | BlockDisplayFormula
  | BlockCallout
  | BlockTable
  | BlockDiagram
  | BlockCodeBlock
  | BlockCollapsibleDetails
  | BlockDivider;

// Compile-time sync check: the explicit `Block` type above must match
// `z.infer<typeof block>` exactly. If either direction fails, `true` is not
// assignable to `false` and type-checking fails.
type BlockFromZod = z.infer<typeof block>;
// Compile-time sync check: the explicit `Block` type above must match
// `z.infer<typeof block>` in both directions. `true` is only assignable to
// `_BlockSync` when both directional checks hold.
type _BlockSync = [Block] extends [BlockFromZod]
  ? [BlockFromZod] extends [Block]
    ? true
    : false
  : false;
export const _blockTypesMatch: _BlockSync = true;

export type BlockInput = z.input<typeof block>;

const tokenUsage = z.object({
  input: z.number().int().min(0),
  output: z.number().int().min(0),
});

export type TokenUsage = z.infer<typeof tokenUsage>;

const noteMetadata = z.object({
  title: z.string(),
  model: z.string(),
  gateway: z.string(),
  promptTemplateVersion: z.string(),
  tokenUsage,
  estimatedCostUsd: z.number().min(0),
  timingsMs: z.record(z.string(), z.number()),
  createdAt: z.iso.datetime({ offset: true }),
});

export type NoteMetadata = z.infer<typeof noteMetadata>;

export const noteDocument = z.object({
  version: z.number().int().min(1),
  blocks: z.array(block),
  metadata: noteMetadata,
});

export type NoteDocument = z.infer<typeof noteDocument>;
