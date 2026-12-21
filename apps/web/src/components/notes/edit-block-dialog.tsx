"use client";

import { useState, type SyntheticEvent } from "react";
import {
  Button,
  Dialog,
  Field,
  Input,
  Select,
  Switch,
  Textarea,
  type SelectOption,
} from "@classor/ui";
import { fa } from "@/i18n/fa";
import type { Block, BlockCallout, Inline } from "@/lib/note-schema";
import {
  fromDraft,
  toDraft,
  type DiagramLayoutDraft,
  type Draft,
  type EditableBlock,
} from "./edit-draft";
import { faNumber } from "./format";

/**
 * Block edit dialog. Fields are shown per block type; the server validates the
 * resulting block against the note schema and marks it `editedByUser`, so an
 * edit only ever replaces the visible block — the original stays in a prior
 * immutable version.
 */

export interface EditBlockDialogProps {
  block: Block | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (block: Block) => void;
}

const INLINE_LABELS: Record<Inline["type"], string> = {
  text: fa.notes.editInlineTextLabel,
  bold: fa.notes.editInlineTextLabel,
  italic: fa.notes.editInlineTextLabel,
  inlineCode: fa.notes.editInlineCodeLabel,
  inlineMath: fa.notes.editInlineMathLabel,
  glossaryTerm: fa.notes.editGlossaryLabel,
};

const VARIANT_OPTIONS: SelectOption[] = [
  { value: "remember", label: fa.notes.calloutVariants.remember },
  { value: "warning", label: fa.notes.calloutVariants.warning },
  { value: "exam-tip", label: fa.notes.calloutVariants["exam-tip"] },
  { value: "tip", label: fa.notes.calloutVariants.tip },
];

const LEVEL_OPTIONS: SelectOption[] = [1, 2, 3, 4, 5, 6].map((level) => ({
  value: String(level),
  label: faNumber(level),
}));

const LAYOUT_OPTIONS: SelectOption[] = [
  { value: "auto", label: fa.notes.diagramLayoutAuto },
  { value: "flow", label: fa.notes.diagramLayouts.flow },
  { value: "list", label: fa.notes.diagramLayouts.list },
  { value: "cycle", label: fa.notes.diagramLayouts.cycle },
];

function TextField({
  label,
  value,
  onChange,
  hint,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string | undefined;
  multiline?: boolean | undefined;
}): React.JSX.Element {
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) =>
        multiline ? (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        ) : (
          <Input
            id={id}
            aria-describedby={describedBy}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        )
      }
    </Field>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
}): React.JSX.Element {
  return (
    <Field label={label}>
      {({ id, describedBy }) => (
        <Select
          id={id}
          value={value}
          onValueChange={onChange}
          options={options}
          {...(describedBy ? { "aria-describedby": describedBy } : {})}
        />
      )}
    </Field>
  );
}

function EditForm({
  block,
  saving,
  error,
  onClose,
  onSave,
}: {
  block: EditableBlock;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (block: Block) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => toDraft(block));
  const [localError, setLocalError] = useState<string | null>(null);

  function update<K extends keyof Draft>(key: K, value: Draft[K]): void {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const next = fromDraft(block, draft);
    if (!next) {
      setLocalError(fa.errors.validation);
      return;
    }
    setLocalError(null);
    onSave(next);
  }

  const shownError = localError ?? error;

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {block.type === "heading" && (
        <>
          <SelectField
            label={fa.notes.editLevelLabel}
            value={String(draft.level)}
            options={LEVEL_OPTIONS}
            onChange={(value) => {
              update("level", Number(value));
            }}
          />
          <TextField
            label={fa.notes.editTextLabel}
            value={draft.text}
            onChange={(value) => {
              update("text", value);
            }}
          />
        </>
      )}

      {block.type === "paragraph" && (
        <>
          <p className="text-xs text-fg-muted">{fa.notes.editParagraphHint}</p>
          {block.inlines.map((part, index) => (
            <TextField
              key={`${part.type}-${String(index)}`}
              label={INLINE_LABELS[part.type]}
              value={draft.inlines[index] ?? ""}
              onChange={(value) => {
                update(
                  "inlines",
                  draft.inlines.map((current, itemIndex) =>
                    itemIndex === index ? value : current,
                  ),
                );
              }}
            />
          ))}
        </>
      )}

      {block.type === "list" && (
        <>
          <Switch
            checked={draft.ordered}
            onCheckedChange={(checked) => {
              update("ordered", checked);
            }}
            label={fa.notes.editListOrderedLabel}
          />
          <p className="text-xs text-fg-muted">{fa.notes.editListItemsHint}</p>
        </>
      )}

      {block.type === "definition" && (
        <>
          <TextField
            label={fa.notes.editTermLabel}
            value={draft.term}
            onChange={(value) => {
              update("term", value);
            }}
          />
          <TextField
            label={fa.notes.editDefinitionLabel}
            value={draft.definition}
            multiline
            onChange={(value) => {
              update("definition", value);
            }}
          />
        </>
      )}

      {block.type === "theoremRule" && (
        <>
          <TextField
            label={fa.notes.editTitleLabel}
            value={draft.title}
            onChange={(value) => {
              update("title", value);
            }}
          />
          <TextField
            label={fa.notes.editStatementLabel}
            value={draft.statement}
            multiline
            onChange={(value) => {
              update("statement", value);
            }}
          />
          <TextField
            label={fa.notes.editProofLabel}
            value={draft.proof}
            multiline
            onChange={(value) => {
              update("proof", value);
            }}
          />
          <Switch
            checked={draft.proofCollapsible}
            onCheckedChange={(checked) => {
              update("proofCollapsible", checked);
            }}
            label={fa.notes.editProofCollapsibleLabel}
          />
        </>
      )}

      {block.type === "example" && (
        <>
          <TextField
            label={fa.notes.editTitleLabel}
            value={draft.title}
            onChange={(value) => {
              update("title", value);
            }}
          />
          <TextField
            label={fa.notes.editStatementLabel}
            value={draft.statement}
            multiline
            onChange={(value) => {
              update("statement", value);
            }}
          />
          <TextField
            label={fa.notes.editSolutionLabel}
            value={draft.solution}
            multiline
            onChange={(value) => {
              update("solution", value);
            }}
          />
        </>
      )}

      {block.type === "displayFormula" && (
        <>
          <TextField
            label={fa.notes.editLatexLabel}
            value={draft.latex}
            multiline
            onChange={(value) => {
              update("latex", value);
            }}
          />
          <TextField
            label={fa.notes.editDerivationLabel}
            value={draft.derivation}
            multiline
            onChange={(value) => {
              update("derivation", value);
            }}
          />
        </>
      )}

      {block.type === "callout" && (
        <>
          <SelectField
            label={fa.notes.editVariantLabel}
            value={draft.variant}
            options={VARIANT_OPTIONS}
            onChange={(value) => {
              update("variant", value as BlockCallout["variant"]);
            }}
          />
          <TextField
            label={fa.notes.editTextLabel}
            value={draft.text}
            multiline
            onChange={(value) => {
              update("text", value);
            }}
          />
        </>
      )}

      {block.type === "table" && (
        <>
          <TextField
            label={fa.notes.editTableColumnsLabel}
            value={draft.columns}
            onChange={(value) => {
              update("columns", value);
            }}
          />
          <TextField
            label={fa.notes.editTableRowsLabel}
            value={draft.rows}
            multiline
            onChange={(value) => {
              update("rows", value);
            }}
          />
        </>
      )}

      {block.type === "diagram" && (
        <>
          <TextField
            label={fa.notes.editDiagramNodesLabel}
            value={draft.nodes}
            multiline
            onChange={(value) => {
              update("nodes", value);
            }}
          />
          <TextField
            label={fa.notes.editDiagramEdgesLabel}
            value={draft.edges}
            multiline
            onChange={(value) => {
              update("edges", value);
            }}
          />
          <SelectField
            label={fa.notes.editDiagramLayoutLabel}
            value={draft.layout}
            options={LAYOUT_OPTIONS}
            onChange={(value) => {
              update("layout", value as DiagramLayoutDraft);
            }}
          />
        </>
      )}

      {block.type === "codeBlock" && (
        <>
          <TextField
            label={fa.notes.editCodeLanguageLabel}
            value={draft.language}
            onChange={(value) => {
              update("language", value);
            }}
          />
          <TextField
            label={fa.notes.editCodeTextLabel}
            value={draft.code}
            multiline
            onChange={(value) => {
              update("code", value);
            }}
          />
        </>
      )}

      {block.type === "collapsibleDetails" && (
        <TextField
          label={fa.notes.editSummaryLabel}
          value={draft.summary}
          onChange={(value) => {
            update("summary", value);
          }}
        />
      )}

      {shownError && (
        <p role="alert" className="text-sm text-danger">
          {shownError}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          {fa.common.cancel}
        </Button>
        <Button type="submit" loading={saving}>
          {fa.notes.saveEdit}
        </Button>
      </div>
    </form>
  );
}

export function EditBlockDialog({
  block,
  saving,
  error,
  onClose,
  onSave,
}: EditBlockDialogProps): React.JSX.Element {
  const editable = block !== null && block.type !== "divider" ? block : null;
  return (
    <Dialog
      open={editable !== null}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={fa.notes.edit}
      description={fa.notes.editHint}
      closeLabel={fa.common.close}
    >
      {editable ? (
        <EditForm
          key={editable.id}
          block={editable}
          saving={saving}
          error={error}
          onClose={onClose}
          onSave={onSave}
        />
      ) : (
        <p className="text-sm text-fg-secondary">{fa.notes.editUnavailable}</p>
      )}
    </Dialog>
  );
}
