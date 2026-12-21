import type {
  Block,
  BlockCallout,
  BlockDiagram,
  Inline,
} from "@/lib/note-schema";

/**
 * Pure conversion between a validated note block and the plain-text form
 * fields used by the edit dialog. Kept free of React so it can be unit-tested:
 * a round trip without changes must reproduce the block's content exactly.
 */

export type EditableBlock = Exclude<Block, { type: "divider" }>;
export type DiagramLayoutDraft = "auto" | NonNullable<BlockDiagram["layout"]>;

export interface Draft {
  text: string;
  title: string;
  term: string;
  definition: string;
  statement: string;
  proof: string;
  latex: string;
  summary: string;
  language: string;
  code: string;
  variant: BlockCallout["variant"];
  level: number;
  ordered: boolean;
  proofCollapsible: boolean;
  solution: string;
  derivation: string;
  columns: string;
  rows: string;
  nodes: string;
  edges: string;
  layout: DiagramLayoutDraft;
  inlines: string[];
}

export function inlineValue(part: Inline): string {
  switch (part.type) {
    case "inlineMath":
      return part.latex;
    case "inlineCode":
      return part.text;
    case "glossaryTerm":
      return part.term;
    default:
      return part.text;
  }
}

export function toDraft(block: EditableBlock): Draft {
  const base: Draft = {
    text: "",
    title: "",
    term: "",
    definition: "",
    statement: "",
    proof: "",
    latex: "",
    summary: "",
    language: "",
    code: "",
    variant: "remember",
    level: 1,
    ordered: false,
    proofCollapsible: false,
    solution: "",
    derivation: "",
    columns: "",
    rows: "",
    nodes: "",
    edges: "",
    layout: "auto",
    inlines: [],
  };
  switch (block.type) {
    case "heading":
      return { ...base, text: block.text, level: block.level };
    case "paragraph":
      return {
        ...base,
        inlines: block.inlines.map((part) => inlineValue(part)),
      };
    case "list":
      return { ...base, ordered: block.ordered };
    case "definition":
      return { ...base, term: block.term, definition: block.definition };
    case "theoremRule":
      return {
        ...base,
        title: block.title ?? "",
        statement: block.statement,
        proof: block.proof ?? "",
        proofCollapsible: block.proofCollapsible ?? false,
      };
    case "example":
      return {
        ...base,
        title: block.title ?? "",
        statement: block.statement,
        solution: (block.solution ?? []).join("\n"),
      };
    case "displayFormula":
      return {
        ...base,
        latex: block.latex,
        derivation: (block.derivation ?? []).join("\n"),
      };
    case "callout":
      return { ...base, variant: block.variant, text: block.text };
    case "table":
      return {
        ...base,
        columns: block.columns.join("، "),
        rows: block.rows.map((row) => row.join(" | ")).join("\n"),
      };
    case "diagram":
      return {
        ...base,
        nodes: block.nodes
          .map((node) => `${node.id} | ${node.label}`)
          .join("\n"),
        edges: block.edges
          .map((edge) =>
            edge.label
              ? `${edge.from} | ${edge.to} | ${edge.label}`
              : `${edge.from} | ${edge.to}`,
          )
          .join("\n"),
        layout: block.layout ?? "auto",
      };
    case "codeBlock":
      return {
        ...base,
        language: block.language,
        code: block.text,
      };
    case "collapsibleDetails":
      return { ...base, summary: block.summary };
  }
}

function nonEmpty(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function lines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Returns null when required fields (table columns, diagram nodes) are empty. */
export function fromDraft(block: EditableBlock, draft: Draft): Block | null {
  switch (block.type) {
    case "heading":
      return { ...block, text: draft.text.trim(), level: draft.level };
    case "paragraph":
      return {
        ...block,
        inlines: block.inlines.map((part, index) => {
          const value = draft.inlines[index] ?? "";
          switch (part.type) {
            case "inlineMath":
              return { ...part, latex: value };
            case "inlineCode":
              return { ...part, text: value };
            case "glossaryTerm":
              return { ...part, term: value };
            default:
              return { ...part, text: value };
          }
        }),
      };
    case "list":
      return { ...block, ordered: draft.ordered };
    case "definition":
      return {
        ...block,
        term: draft.term.trim(),
        definition: draft.definition.trim(),
      };
    case "theoremRule":
      return {
        ...block,
        title: nonEmpty(draft.title),
        statement: draft.statement.trim(),
        proof: nonEmpty(draft.proof),
        proofCollapsible: draft.proofCollapsible,
      };
    case "example": {
      const solution = lines(draft.solution);
      return {
        ...block,
        title: nonEmpty(draft.title),
        statement: draft.statement.trim(),
        solution: solution.length > 0 ? solution : undefined,
      };
    }
    case "displayFormula": {
      const derivation = lines(draft.derivation);
      return {
        ...block,
        latex: draft.latex.trim(),
        derivation: derivation.length > 0 ? derivation : undefined,
      };
    }
    case "callout":
      return { ...block, variant: draft.variant, text: draft.text.trim() };
    case "table": {
      const columns = draft.columns
        .split(/[,،]/)
        .map((column) => column.trim())
        .filter((column) => column.length > 0);
      const rows = lines(draft.rows).map((line) =>
        line.split("|").map((cell) => cell.trim()),
      );
      if (columns.length === 0) return null;
      return { ...block, columns, rows };
    }
    case "diagram": {
      const nodes = lines(draft.nodes).map((line, index) => {
        const parts = line.split("|").map((part) => part.trim());
        const id = parts[0] ?? "";
        if (parts.length >= 2 && id.length > 0) {
          return { id, label: parts.slice(1).join(" | ") };
        }
        return { id: `n${String(index + 1)}`, label: line };
      });
      if (nodes.length === 0) return null;
      const edges = lines(draft.edges)
        .map((line) => {
          const parts = line.split("|").map((part) => part.trim());
          const from = parts[0] ?? "";
          const to = parts[1] ?? "";
          const label = parts.slice(2).join(" | ");
          return label.length > 0 ? { from, to, label } : { from, to };
        })
        .filter((edge) => edge.from.length > 0 && edge.to.length > 0);
      return {
        ...block,
        nodes,
        edges,
        layout: draft.layout === "auto" ? undefined : draft.layout,
      };
    }
    case "codeBlock":
      return {
        ...block,
        language: draft.language.trim(),
        text: draft.code,
      };
    case "collapsibleDetails":
      return { ...block, summary: draft.summary.trim() };
  }
}
