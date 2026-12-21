import {
  ArrowLeft,
  Bookmark,
  GraduationCap,
  Lightbulb,
  Pencil,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Badge, IconButton, cn } from "@classor/ui";
import { fa } from "@/i18n/fa";
import type {
  Block,
  BlockCallout,
  BlockCodeBlock,
  BlockCollapsibleDetails,
  BlockDefinition,
  BlockDiagram,
  BlockDisplayFormula,
  BlockExample,
  BlockHeading,
  BlockList,
  BlockParagraph,
  BlockTable,
  BlockTheoremRule,
} from "@/lib/note-schema";
import { faNumber, faSeconds } from "./format";
import { Inlines } from "./inlines";
import { DisplayMath } from "./math";

/**
 * Block renderers for study notes. Everything is rendered through React text
 * nodes or KaTeX with `trust: false`; never as raw HTML from the model.
 * Origin, uncertainty and user-edit markers stay visible so lecture content
 * and Classor-added explanations can always be told apart.
 */

export interface NoteBlocksProps {
  blocks: Block[];
  depth?: number | undefined;
  editMode?: boolean | undefined;
  showSources?: boolean | undefined;
  onEdit?: ((block: Block) => void) | undefined;
  onRegenerateSection?: ((headingId: string) => void) | undefined;
  regeneratingSectionId?: string | null | undefined;
}

interface BlockRendererProps extends Omit<NoteBlocksProps, "blocks"> {
  block: Block;
  isTopLevel: boolean;
}

const CALLOUT_STYLES: Record<
  BlockCallout["variant"],
  { box: string; labelClass: string; Icon: LucideIcon }
> = {
  remember: {
    box: "border-info bg-info-soft",
    labelClass: "text-info",
    Icon: Bookmark,
  },
  warning: {
    box: "border-warning bg-warning-soft",
    labelClass: "text-warning",
    Icon: TriangleAlert,
  },
  "exam-tip": {
    box: "border-accent-fill bg-accent-soft",
    labelClass: "text-accent",
    Icon: GraduationCap,
  },
  tip: {
    box: "border-success bg-success-soft",
    labelClass: "text-success",
    Icon: Lightbulb,
  },
};

function hasBadges(block: Block): boolean {
  return block.origin === "added" || block.uncertain || block.editedByUser;
}

function BlockBadges({ block }: { block: Block }): React.JSX.Element | null {
  if (!hasBadges(block)) return null;
  return (
    <div className="mb-1 flex flex-wrap items-center gap-2">
      {block.origin === "added" && (
        <Badge variant="accent">{fa.notes.addedByClassor}</Badge>
      )}
      {block.uncertain && (
        <span title={fa.notes.uncertainHint}>
          <Badge variant="warning">{fa.notes.uncertain}</Badge>
        </span>
      )}
      {block.editedByUser && (
        <Badge variant="info">{fa.notes.editedByYou}</Badge>
      )}
    </div>
  );
}

function SourceLine({ block }: { block: Block }): React.JSX.Element | null {
  if (block.sourceRefs.length === 0) return null;
  return (
    <p className="mt-1 text-xs text-fg-muted">
      <span className="font-medium">{fa.notes.sourceLabel}:</span>{" "}
      {block.sourceRefs.map((ref, index) => (
        <span key={`${ref.transcriptId}-${String(index)}`}>
          {index > 0 ? "، " : null}
          {fa.notes.sourceAt} {faSeconds(ref.startMs)} {fa.notes.sourceTo}{" "}
          {faSeconds(ref.endMs)}
        </span>
      ))}
    </p>
  );
}

function HeadingView({
  block,
  isTopLevel,
  editMode,
  onEdit,
  onRegenerateSection,
  regeneratingSectionId,
}: {
  block: BlockHeading;
  isTopLevel: boolean;
  editMode: boolean;
  onEdit?: ((block: Block) => void) | undefined;
  onRegenerateSection?: ((headingId: string) => void) | undefined;
  regeneratingSectionId?: string | null | undefined;
}): React.JSX.Element {
  const Tag =
    block.level <= 1
      ? "h2"
      : block.level === 2
        ? "h3"
        : block.level === 3
          ? "h4"
          : "h5";
  const sizeClass =
    block.level <= 1 ? "text-xl" : block.level === 2 ? "text-lg" : "text-md";
  const busy = regeneratingSectionId === block.id;
  return (
    <div id={`note-${block.id}`} className="scroll-mt-24">
      <div className="flex items-start justify-between gap-2">
        <Tag className={cn("font-display font-semibold text-fg", sizeClass)}>
          {block.text}
        </Tag>
        <div className="flex shrink-0 items-center gap-1 print-hide">
          {isTopLevel && onRegenerateSection && (
            <IconButton
              label={fa.notes.regenerateSection}
              className="size-9 opacity-70 hover:opacity-100"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => {
                onRegenerateSection(block.id);
              }}
            >
              <RotateCcw
                size={16}
                strokeWidth={1.5}
                aria-hidden
                className={
                  busy ? "animate-spin motion-reduce:animate-none" : ""
                }
              />
            </IconButton>
          )}
          {editMode && onEdit && (
            <IconButton
              label={fa.notes.edit}
              className="size-9"
              onClick={() => {
                onEdit(block);
              }}
            >
              <Pencil size={15} strokeWidth={1.5} aria-hidden />
            </IconButton>
          )}
        </div>
      </div>
      {block.origin === "added" && (
        <div className="mt-1">
          <Badge variant="accent">{fa.notes.addedByClassor}</Badge>
        </div>
      )}
    </div>
  );
}

function DefinitionView({
  block,
}: {
  block: BlockDefinition;
}): React.JSX.Element {
  return (
    <div className="rounded-md border-s-4 border-info bg-info-soft px-4 py-3">
      <div className="mb-1 text-xs font-medium text-info">
        {fa.notes.blockLabels.definition}
      </div>
      <p className="font-semibold text-fg">{block.term}</p>
      <p className="mt-1 whitespace-pre-line text-fg">{block.definition}</p>
    </div>
  );
}

function TheoremView({
  block,
}: {
  block: BlockTheoremRule;
}): React.JSX.Element {
  return (
    <section className="rounded-md border border-border bg-surface p-4">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="info">{fa.notes.blockLabels.theorem}</Badge>
        {block.title && (
          <h4 className="font-display text-base font-semibold text-fg">
            {block.title}
          </h4>
        )}
      </header>
      <p className="whitespace-pre-line text-fg">{block.statement}</p>
      {block.proof &&
        (block.proofCollapsible ? (
          <details className="mt-3 rounded-sm bg-surface-2 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-fg-secondary">
              {fa.notes.blockLabels.proof}
            </summary>
            <p className="mt-2 whitespace-pre-line text-fg">{block.proof}</p>
          </details>
        ) : (
          <div className="mt-3 border-t border-border pt-2">
            <h5 className="text-xs font-medium text-fg-muted">
              {fa.notes.blockLabels.proof}
            </h5>
            <p className="mt-1 whitespace-pre-line text-fg">{block.proof}</p>
          </div>
        ))}
    </section>
  );
}

function ExampleView({ block }: { block: BlockExample }): React.JSX.Element {
  return (
    <section className="rounded-md border border-border bg-surface p-4">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="accent">{fa.notes.blockLabels.example}</Badge>
        {block.title && (
          <h4 className="font-display text-base font-semibold text-fg">
            {block.title}
          </h4>
        )}
      </header>
      <p className="whitespace-pre-line text-fg">{block.statement}</p>
      {block.solution && block.solution.length > 0 && (
        <div className="mt-3 border-t border-border pt-2">
          <h5 className="text-xs font-medium text-fg-muted">
            {fa.notes.blockLabels.solution}
          </h5>
          <ol className="mt-1 list-decimal space-y-1 ps-5">
            {block.solution.map((step, index) => (
              <li key={String(index)} className="whitespace-pre-line">
                {step}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function FormulaView({
  block,
}: {
  block: BlockDisplayFormula;
}): React.JSX.Element {
  return (
    <div className="rounded-md border border-border bg-surface px-4 py-2">
      <DisplayMath latex={block.latex} />
      {block.derivation && block.derivation.length > 0 && (
        <ol className="mt-1 space-y-1 border-t border-border pt-2 text-sm text-fg-secondary">
          {block.derivation.map((step, index) => (
            <li key={String(index)} className="flex gap-2">
              <span className="shrink-0 text-fg-muted">
                {faNumber(index + 1)}.
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function CalloutView({ block }: { block: BlockCallout }): React.JSX.Element {
  const style = CALLOUT_STYLES[block.variant];
  const Icon = style.Icon;
  return (
    <aside className={cn("rounded-md border-s-4 px-4 py-3", style.box)}>
      <div
        className={cn(
          "mb-1 flex items-center gap-1.5 text-xs font-medium",
          style.labelClass,
        )}
      >
        <Icon size={14} strokeWidth={1.5} aria-hidden />
        {fa.notes.calloutVariants[block.variant]}
      </div>
      <p className="whitespace-pre-line text-fg">{block.text}</p>
    </aside>
  );
}

function TableView({ block }: { block: BlockTable }): React.JSX.Element {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-surface-2">
          <tr>
            {block.columns.map((column, index) => (
              <th
                key={String(index)}
                scope="col"
                className="px-3 py-2 text-start font-medium text-fg"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={String(rowIndex)} className="border-t border-border">
              {row.map((cell, cellIndex) => (
                <td
                  key={String(cellIndex)}
                  className="px-3 py-2 align-top text-fg"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DiagramView({ block }: { block: BlockDiagram }): React.JSX.Element {
  const labelById = new Map(block.nodes.map((node) => [node.id, node.label]));
  return (
    <div className="rounded-md border border-border bg-surface p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-medium text-fg-muted">
          {fa.notes.blockLabels.diagram}
        </span>
        {block.layout && (
          <Badge variant="neutral">
            {fa.notes.diagramLayouts[block.layout]}
          </Badge>
        )}
      </div>
      <ol className="space-y-3">
        {block.nodes.map((node, index) => {
          const outgoing = block.edges.filter((edge) => edge.from === node.id);
          return (
            <li
              key={node.id}
              className="rounded-sm border border-border bg-surface-2 px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-medium text-accent">
                  {faNumber(index + 1)}
                </span>
                <span className="text-fg">{node.label}</span>
              </div>
              {outgoing.length > 0 && (
                <ul className="ms-8 mt-1 space-y-1 text-xs text-fg-secondary">
                  {outgoing.map((edge, edgeIndex) => (
                    <li
                      key={`${edge.from}-${edge.to}-${String(edgeIndex)}`}
                      className="flex flex-wrap items-center gap-1"
                    >
                      <ArrowLeft size={12} strokeWidth={1.5} aria-hidden />
                      <span className="text-fg">
                        {labelById.get(edge.to) ?? edge.to}
                      </span>
                      {edge.label && (
                        <span className="text-fg-muted">({edge.label})</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function CodeView({ block }: { block: BlockCodeBlock }): React.JSX.Element {
  return (
    <div>
      {block.language && (
        <div className="mb-1 text-xs font-medium text-fg-muted">
          {block.language}
        </div>
      )}
      <pre
        dir="ltr"
        className="overflow-x-auto rounded-md border border-border bg-surface-2 p-3 text-left font-mono text-sm leading-7 text-fg"
      >
        <code>{block.text}</code>
      </pre>
    </div>
  );
}

function ParagraphView({
  block,
}: {
  block: BlockParagraph;
}): React.JSX.Element {
  return (
    <p className="text-fg">
      <Inlines inlines={block.inlines} />
    </p>
  );
}

function ListView({
  block,
  depth = 0,
  editMode = false,
  showSources = false,
  onEdit,
  onRegenerateSection,
  regeneratingSectionId,
}: {
  block: BlockList;
  depth?: number | undefined;
  editMode?: boolean | undefined;
  showSources?: boolean | undefined;
  onEdit?: ((block: Block) => void) | undefined;
  onRegenerateSection?: ((headingId: string) => void) | undefined;
  regeneratingSectionId?: string | null | undefined;
}): React.JSX.Element {
  const ListTag = block.ordered ? "ol" : "ul";
  return (
    <ListTag
      className={cn(
        "space-y-2 ps-6 marker:text-fg-muted",
        block.ordered ? "list-decimal" : "list-disc",
      )}
    >
      {block.items.map((item) => (
        <li key={item.id} className="ps-1">
          <BlockRenderer
            block={item}
            depth={depth + 1}
            isTopLevel={false}
            editMode={editMode}
            showSources={showSources}
            onEdit={onEdit}
            onRegenerateSection={onRegenerateSection}
            regeneratingSectionId={regeneratingSectionId}
          />
        </li>
      ))}
    </ListTag>
  );
}

function CollapsibleView({
  block,
  depth = 0,
  editMode = false,
  showSources = false,
  onEdit,
  onRegenerateSection,
  regeneratingSectionId,
}: {
  block: BlockCollapsibleDetails;
  depth?: number | undefined;
  editMode?: boolean | undefined;
  showSources?: boolean | undefined;
  onEdit?: ((block: Block) => void) | undefined;
  onRegenerateSection?: ((headingId: string) => void) | undefined;
  regeneratingSectionId?: string | null | undefined;
}): React.JSX.Element {
  return (
    <details className="rounded-md border border-border bg-surface">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-fg">
        {block.summary}
      </summary>
      <div className="border-t border-border px-4 py-3">
        <NoteBlocks
          blocks={block.content}
          depth={depth + 1}
          editMode={editMode}
          showSources={showSources}
          onEdit={onEdit}
          onRegenerateSection={onRegenerateSection}
          regeneratingSectionId={regeneratingSectionId}
        />
      </div>
    </details>
  );
}

function BlockContent({
  block,
  props,
  isTopLevel,
}: {
  block: Block;
  props: Omit<NoteBlocksProps, "blocks">;
  isTopLevel: boolean;
}): React.JSX.Element {
  switch (block.type) {
    case "heading":
      return (
        <HeadingView
          block={block}
          isTopLevel={isTopLevel}
          editMode={props.editMode ?? false}
          onEdit={props.onEdit}
          onRegenerateSection={props.onRegenerateSection}
          regeneratingSectionId={props.regeneratingSectionId}
        />
      );
    case "paragraph":
      return <ParagraphView block={block} />;
    case "list":
      return (
        <ListView
          block={block}
          depth={props.depth}
          editMode={props.editMode}
          showSources={props.showSources}
          onEdit={props.onEdit}
          onRegenerateSection={props.onRegenerateSection}
          regeneratingSectionId={props.regeneratingSectionId}
        />
      );
    case "definition":
      return <DefinitionView block={block} />;
    case "theoremRule":
      return <TheoremView block={block} />;
    case "example":
      return <ExampleView block={block} />;
    case "displayFormula":
      return <FormulaView block={block} />;
    case "callout":
      return <CalloutView block={block} />;
    case "table":
      return <TableView block={block} />;
    case "diagram":
      return <DiagramView block={block} />;
    case "codeBlock":
      return <CodeView block={block} />;
    case "collapsibleDetails":
      return (
        <CollapsibleView
          block={block}
          depth={props.depth}
          editMode={props.editMode}
          showSources={props.showSources}
          onEdit={props.onEdit}
          onRegenerateSection={props.onRegenerateSection}
          regeneratingSectionId={props.regeneratingSectionId}
        />
      );
    case "divider":
      return <hr className="my-6 border-border" />;
  }
}

export function BlockRenderer({
  block,
  isTopLevel,
  ...props
}: BlockRendererProps): React.JSX.Element {
  if (block.type === "divider") {
    return <hr className="my-6 border-border" />;
  }
  const editMode = props.editMode ?? false;
  const addedBox = block.origin === "added" && block.type !== "heading";
  const showToolbar = hasBadges(block) || editMode;
  return (
    <div
      className={cn(
        "note-block",
        block.type === "heading" && "pt-4 first:pt-0",
        addedBox &&
          "rounded-md border-s-2 border-accent-fill bg-accent-soft px-4 py-3",
      )}
    >
      {block.type !== "heading" && showToolbar && (
        <div className="flex items-start justify-between gap-2">
          <BlockBadges block={block} />
          {editMode && props.onEdit && (
            <IconButton
              label={fa.notes.edit}
              className="ms-auto size-8 shrink-0 print-hide"
              onClick={() => {
                props.onEdit?.(block);
              }}
            >
              <Pencil size={14} strokeWidth={1.5} aria-hidden />
            </IconButton>
          )}
        </div>
      )}
      <BlockContent block={block} props={props} isTopLevel={isTopLevel} />
      {props.showSources && <SourceLine block={block} />}
    </div>
  );
}

export function NoteBlocks({
  blocks,
  depth = 0,
  editMode = false,
  showSources = false,
  onEdit,
  onRegenerateSection,
  regeneratingSectionId,
}: NoteBlocksProps): React.JSX.Element {
  return (
    <div className="space-y-4">
      {blocks.map((block) => (
        <BlockRenderer
          key={block.id}
          block={block}
          depth={depth}
          isTopLevel={depth === 0}
          editMode={editMode}
          showSources={showSources}
          onEdit={onEdit}
          onRegenerateSection={onRegenerateSection}
          regeneratingSectionId={regeneratingSectionId}
        />
      ))}
    </div>
  );
}
