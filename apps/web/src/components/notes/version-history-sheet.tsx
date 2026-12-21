"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Sheet, Skeleton } from "@classor/ui";
import { fa } from "@/i18n/fa";
import {
  errorMessage,
  parseVersionDetail,
  parseVersionList,
  readApiJson,
  type VersionDetailResponse,
  type VersionListResponse,
} from "./api";
import { faDateTime, faNumber } from "./format";

export interface VersionHistorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  noteId: string;
  currentVersionId: string | null;
  onRestored: (result: VersionDetailResponse) => void;
}

function operationLabel(metadata: Record<string, unknown>): string {
  const operation =
    typeof metadata.operation === "string" ? metadata.operation : "generation";
  const labels: Record<string, string> = fa.notes.operations;
  return labels[operation] ?? fa.notes.operations.other;
}

export function VersionHistorySheet({
  open,
  onOpenChange,
  noteId,
  currentVersionId,
  onRestored,
}: VersionHistorySheetProps): React.JSX.Element {
  const [data, setData] = useState<VersionListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/notes/${noteId}/versions`, {
        cache: "no-store",
      });
      setData(parseVersionList(await readApiJson(response)));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [noteId]);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      void load();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [open, load]);

  async function restore(versionId: string): Promise<void> {
    if (!window.confirm(fa.notes.restoreConfirm)) return;
    setRestoringId(versionId);
    setError(null);
    try {
      const response = await fetch(
        `/api/v1/notes/${noteId}/versions/${versionId}`,
        { method: "POST" },
      );
      const result = parseVersionDetail(await readApiJson(response));
      onRestored(result);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRestoringId(null);
    }
  }

  const activeVersionId = data?.currentVersionId ?? currentVersionId;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      side="inline-end"
      title={fa.notes.versions}
      closeLabel={fa.common.close}
    >
      <div className="space-y-3">
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {loading && !data && (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {data && data.versions.length === 0 && (
          <p className="text-sm text-fg-secondary">{fa.notes.versionsEmpty}</p>
        )}
        {data?.versions.map((version) => {
          const isCurrent = version.id === activeVersionId;
          const restoring = restoringId === version.id;
          return (
            <div
              key={version.id}
              className="rounded-md border border-border bg-surface p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">
                  {fa.notes.versionLabel} {faNumber(version.versionNumber)}
                </span>
                <span className="text-xs text-fg-muted">
                  {operationLabel(version.metadata)}
                </span>
                {isCurrent && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                    {fa.notes.versionCurrent}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-fg-muted">
                {faDateTime(version.createdAt)}
              </p>
              {!isCurrent && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  loading={restoring}
                  disabled={restoringId !== null}
                  onClick={() => {
                    void restore(version.id);
                  }}
                >
                  {fa.notes.restoreVersion}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
