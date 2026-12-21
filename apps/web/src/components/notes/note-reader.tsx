"use client";

import { useState } from "react";
import { Badge, Button, Card, Sheet, cn } from "@classor/ui";
import { List, TriangleAlert } from "lucide-react";
import { fa } from "@/i18n/fa";
import type { Block, BlockHeading, NoteDocument } from "@/lib/note-schema";
import type { NoteSummary, NoteVersionRecord } from "./api";
import { NoteBlocks } from "./block-renderer";
import { faDateTime, faNumber, faPercent } from "./format";

export interface QualitySummary {
  warnings: string[];
  coverageRatio: number | null;
  addedRatio: number | null;
}

export interface NoteReaderProps {
  note: NoteSummary;
  document: NoteDocument;
  version: NoteVersionRecord | null;
  editMode: boolean;
  showSources: boolean;
  quality: QualitySummary | null;
  regeneratingSectionId: string | null;
  onToggleEditMode: () => void;
  onToggleSources: () => void;
  onOpenVersions: () => void;
  onOpenRegenerate: () => void;
  onPrint: () => void;
  onDelete: () => void;
  onEditBlock: (block: Block) => void;
  onRegenerateSection: (headingId: string) => void;
}

const COVERAGE_GOOD_THRESHOLD = 0.8;

function qualityFromMetadata(
  metadata: Record<string, unknown> | null,
): QualitySummary | null {
  if (!metadata) return null;
  const raw = metadata.quality;
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const warnings = Array.isArray(record.warnings)
    ? record.warnings.filter((item): item is string => typeof item === "string")
    : [];
  const coverageRatio =
    typeof record.coverageRatio === "number" ? record.coverageRatio : null;
  const addedRatio =
    typeof record.addedRatio === "number" ? record.addedRatio : null;
  return { warnings, coverageRatio, addedRatio };
}

export function readQuality(
  metadata: Record<string, unknown> | null,
): QualitySummary | null {
  return qualityFromMetadata(metadata);
}

function QualityPanel({
  quality,
}: {
  quality: QualitySummary;
}): React.JSX.Element | null {
  const labels: Record<string, string> = fa.notes.warningLabels;
  const warningTexts = quality.warnings
    .map((code) => labels[code])
    .filter((text): text is string => typeof text === "string");
  const hasCoverage = quality.coverageRatio !== null;
  const hasAdded = quality.addedRatio !== null;
  if (!hasCoverage && !hasAdded && warningTexts.length === 0) return null;
  const coverageGood =
    quality.coverageRatio !== null &&
    quality.coverageRatio >= COVERAGE_GOOD_THRESHOLD &&
    !quality.warnings.includes("coverage_gap");
  return (
    <Card className="space-y-2 p-4 print-hide">
      <div className="flex flex-wrap items-center gap-2">
        {hasCoverage && (
          <>
            <Badge variant={coverageGood ? "success" : "warning"}>
              {fa.notes.coverTitle}: {faPercent(quality.coverageRatio ?? 0)}
            </Badge>
            <span className="text-xs text-fg-secondary">
              {coverageGood ? fa.notes.coverageGood : fa.notes.coverageGap}
            </span>
          </>
        )}
        {hasAdded && (
          <Badge variant="neutral">
            {fa.notes.addedRatioLabel}: {faPercent(quality.addedRatio ?? 0)}
          </Badge>
        )}
      </div>
      {warningTexts.length > 0 && (
        <div className="space-y-1">
          <h2 className="text-xs font-medium text-fg-secondary">
            {fa.notes.warningsTitle}
          </h2>
          <ul className="space-y-1">
            {warningTexts.map((text, index) => (
              <li
                key={`${text}-${String(index)}`}
                className="flex items-start gap-1.5 text-xs text-fg-secondary"
              >
                <TriangleAlert
                  size={14}
                  strokeWidth={1.5}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-warning"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function TableOfContents({
  sections,
  onNavigate,
}: {
  sections: BlockHeading[];
  onNavigate?: () => void;
}): React.JSX.Element {
  return (
    <nav aria-label={fa.notes.toc} className="space-y-2">
      <h2 className="font-display text-sm font-semibold text-fg">
        {fa.notes.toc}
      </h2>
      <ul className="space-y-1 border-s border-border ps-3">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#note-${section.id}`}
              onClick={onNavigate}
              className={cn(
                "block rounded-sm py-1 text-sm text-fg-secondary transition-colors hover:text-fg",
                section.level > 1 && "ps-3 text-xs",
              )}
            >
              {section.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function NoteReader({
  note,
  document,
  version,
  editMode,
  showSources,
  quality,
  regeneratingSectionId,
  onToggleEditMode,
  onToggleSources,
  onOpenVersions,
  onOpenRegenerate,
  onPrint,
  onDelete,
  onEditBlock,
  onRegenerateSection,
}: NoteReaderProps): React.JSX.Element {
  const [tocOpen, setTocOpen] = useState(false);
  const sections = document.blocks.filter(
    (block): block is BlockHeading => block.type === "heading",
  );
  const hasToc = sections.length > 0;

  return (
    <div className="space-y-4">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="font-display text-xl font-semibold text-fg">
              {document.metadata.title || note.title}
            </h1>
            <p className="text-xs text-fg-muted">
              {version
                ? `${fa.notes.versionLabel} ${faNumber(version.versionNumber)} — ${faDateTime(version.createdAt)}`
                : faDateTime(document.metadata.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 print-hide">
            <Button size="sm" variant="secondary" onClick={onToggleEditMode}>
              {editMode ? fa.notes.doneEditing : fa.notes.editMode}
            </Button>
            <Button
              size="sm"
              variant={showSources ? "secondary" : "ghost"}
              onClick={onToggleSources}
            >
              {showSources ? fa.notes.hideSources : fa.notes.showSources}
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenVersions}>
              {fa.notes.versions}
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenRegenerate}>
              {fa.notes.regenerate}
            </Button>
            <Button size="sm" variant="ghost" onClick={onPrint}>
              {fa.notes.print}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger hover:bg-danger-soft hover:text-danger"
              onClick={onDelete}
            >
              {fa.notes.deleteNote}
            </Button>
          </div>
        </div>
        {hasToc && (
          <Button
            size="sm"
            variant="ghost"
            className="lg:hidden print-hide"
            onClick={() => {
              setTocOpen(true);
            }}
          >
            <List size={16} strokeWidth={1.5} aria-hidden />
            {fa.notes.toc}
          </Button>
        )}
      </header>

      {quality && <QualityPanel quality={quality} />}

      {editMode && (
        <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-fg print-hide">
          {fa.notes.editHint}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,var(--measure-notes))_12rem] lg:justify-center">
        <article className="note-article min-w-0 font-reading text-md leading-loose text-fg">
          <NoteBlocks
            blocks={document.blocks}
            editMode={editMode}
            showSources={showSources}
            onEdit={onEditBlock}
            onRegenerateSection={onRegenerateSection}
            regeneratingSectionId={regeneratingSectionId}
          />
        </article>
        {hasToc && (
          <aside className="hidden lg:block print-hide">
            <div className="sticky top-6">
              <TableOfContents sections={sections} />
            </div>
          </aside>
        )}
      </div>

      {hasToc && (
        <Sheet
          open={tocOpen}
          onOpenChange={setTocOpen}
          side="bottom"
          title={fa.notes.toc}
          closeLabel={fa.common.close}
        >
          <TableOfContents
            sections={sections}
            onNavigate={() => {
              setTocOpen(false);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}
