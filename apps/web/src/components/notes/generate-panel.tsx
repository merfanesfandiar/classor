"use client";

import { useState } from "react";
import {
  Button,
  Checkbox,
  Field,
  Progress,
  Select,
  Switch,
  type SelectOption,
} from "@classor/ui";
import { fa } from "@/i18n/fa";
import type { NoteOptions } from "./api";
import { faNumber } from "./format";

const DETAIL_OPTIONS: SelectOption[] = [
  { value: "brief", label: fa.notes.detailBrief },
  { value: "standard", label: fa.notes.detailStandard },
  { value: "detailed", label: fa.notes.detailDetailed },
];

export interface GeneratePanelProps {
  options: NoteOptions;
  onOptionsChange: (options: NoteOptions) => void;
  consentGiven: boolean;
  hasEdits: boolean;
  generating: boolean;
  elapsedSeconds: number;
  error: string | null;
  submitLabel?: string;
  onGenerate: (consent: boolean, confirmOverwriteEdits: boolean) => void;
  onCancel?: () => void;
}

/**
 * Generation options + explicit consent. The submit button stays disabled
 * until required consent / overwrite confirmations are ticked; the server
 * enforces the same rules, so this is convenience, not the security boundary.
 */
export function GeneratePanel({
  options,
  onOptionsChange,
  consentGiven,
  hasEdits,
  generating,
  elapsedSeconds,
  error,
  submitLabel = fa.notes.generate,
  onGenerate,
  onCancel,
}: GeneratePanelProps): React.JSX.Element {
  const [consent, setConsent] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  if (generating) {
    return (
      <div className="space-y-3" aria-live="polite">
        <p className="text-sm font-medium text-fg">{fa.notes.generating}</p>
        <Progress label={fa.notes.generating} />
        <p className="text-sm text-fg-secondary">{fa.notes.generateHint}</p>
        <p className="text-xs text-fg-muted">
          {fa.notes.elapsedLabel}: {faNumber(elapsedSeconds)}{" "}
          {fa.notes.secondsUnit}
        </p>
      </div>
    );
  }

  const needsConsent = !consentGiven;
  const needsOverwrite = hasEdits;
  const canSubmit =
    (!needsConsent || consent) && (!needsOverwrite || confirmOverwrite);

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <Field label={fa.notes.detailLabel}>
          {({ id, describedBy }) => (
            <Select
              id={id}
              value={options.detailLevel}
              options={DETAIL_OPTIONS}
              onValueChange={(value) => {
                if (
                  value === "brief" ||
                  value === "standard" ||
                  value === "detailed"
                ) {
                  onOptionsChange({ ...options, detailLevel: value });
                }
              }}
              {...(describedBy ? { "aria-describedby": describedBy } : {})}
            />
          )}
        </Field>

        <div>
          <Switch
            checked={options.includeAddedExplanations}
            onCheckedChange={(checked) => {
              onOptionsChange({
                ...options,
                includeAddedExplanations: checked,
              });
            }}
            label={fa.notes.includeAddedLabel}
          />
          <p className="mt-1 text-xs text-fg-muted">
            {fa.notes.includeAddedHint}
          </p>
        </div>

        {needsConsent && (
          <div className="space-y-2 rounded-md bg-info-soft p-3">
            <p className="text-sm text-fg">{fa.notes.privacyNotice}</p>
            <Checkbox
              checked={consent}
              onCheckedChange={setConsent}
              label={fa.notes.privacyConsent}
            />
          </div>
        )}

        {needsOverwrite && (
          <div className="space-y-2 rounded-md bg-warning-soft p-3">
            <p className="text-sm text-fg">{fa.notes.overwriteEditsNote}</p>
            <Checkbox
              checked={confirmOverwrite}
              onCheckedChange={setConfirmOverwrite}
              label={fa.notes.confirmOverwriteEdits}
            />
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onGenerate(consent, confirmOverwrite);
          }}
        >
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {fa.common.cancel}
          </Button>
        )}
      </div>
    </div>
  );
}
