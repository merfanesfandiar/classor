"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  useToast,
} from "@classor/ui";
import { BookOpen } from "lucide-react";
import { fa } from "@/i18n/fa";
import type { Block } from "@/lib/note-schema";
import {
  errorMessage,
  fetchLectureNotes,
  NotesApiError,
  parseEditResponse,
  parseGenerateResponse,
  parseSectionResponse,
  readApiJson,
  type LectureNotesState,
  type NoteOptions,
  type VersionDetailResponse,
} from "./api";
import { hasUserEdits } from "./document-utils";
import { EditBlockDialog } from "./edit-block-dialog";
import { GeneratePanel } from "./generate-panel";
import { NoteReader, readQuality, type QualitySummary } from "./note-reader";
import { VersionHistorySheet } from "./version-history-sheet";

export interface NotesTabProps {
  lectureId: string;
}

/**
 * Notes workspace for one lecture: generation options and consent, reading
 * view, block editing, section regeneration and immutable version history.
 */
export function NotesTab({ lectureId }: NotesTabProps): React.JSX.Element {
  const { toast } = useToast();
  const [data, setData] = useState<LectureNotesState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [options, setOptions] = useState<NoteOptions>({
    detailLevel: "standard",
    includeAddedExplanations: true,
  });
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [quality, setQuality] = useState<QualitySummary | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [editingBlock, setEditingBlock] = useState<Block | null>(null);
  const [savingBlock, setSavingBlock] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [regeneratingSectionId, setRegeneratingSectionId] = useState<
    string | null
  >(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoadError(null);
    try {
      const next = await fetchLectureNotes(lectureId);
      setData(next);
      setQuality(readQuality(next.version?.metadata ?? null));
    } catch (caught) {
      setLoadError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [lectureId]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void load();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [load]);

  useEffect(() => {
    if (!generating) return;
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [generating]);

  async function generate(
    consent: boolean,
    confirmOverwriteEdits: boolean,
  ): Promise<void> {
    setGenerating(true);
    setGenError(null);
    setElapsed(0);
    try {
      const response = await fetch(`/api/v1/lectures/${lectureId}/notes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          detailLevel: options.detailLevel,
          includeAddedExplanations: options.includeAddedExplanations,
          ...(consent ? { privacyConsent: true } : {}),
          confirmOverwriteEdits,
        }),
      });
      const result = parseGenerateResponse(await readApiJson(response));
      setData({
        note: result.note,
        version: result.version,
        document: result.document,
        latestRun: result.run,
        consentGiven: true,
        transcriptReady: true,
        hasEdits: hasUserEdits(result.document.blocks),
      });
      setQuality({
        warnings: result.warnings,
        coverageRatio: result.coverageRatio,
        addedRatio: result.addedRatio,
      });
      setRegenOpen(false);
      setEditMode(false);
      toast({ title: fa.notes.generated, variant: "success" });
    } catch (caught) {
      setGenError(errorMessage(caught));
    } finally {
      setGenerating(false);
    }
  }

  async function saveBlock(next: Block): Promise<void> {
    const noteId = data?.note?.id;
    if (!noteId) return;
    setSavingBlock(true);
    setBlockError(null);
    try {
      const response = await fetch(
        `/api/v1/notes/${noteId}/blocks/${encodeURIComponent(next.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ block: next }),
        },
      );
      const result = parseEditResponse(await readApiJson(response));
      setData((previous) =>
        previous
          ? {
              ...previous,
              note: result.note,
              version: result.version,
              document: result.document,
              hasEdits: true,
            }
          : previous,
      );
      setEditingBlock(null);
      toast({ title: fa.notes.saved, variant: "success" });
    } catch (caught) {
      setBlockError(errorMessage(caught));
    } finally {
      setSavingBlock(false);
    }
  }

  async function requestSectionRegeneration(headingId: string): Promise<void> {
    const noteId = data?.note?.id;
    if (!noteId) return;
    setRegeneratingSectionId(headingId);
    try {
      const attempt = async (
        confirmOverwriteEdits: boolean,
      ): Promise<unknown> => {
        const response = await fetch(
          `/api/v1/notes/${noteId}/sections/${encodeURIComponent(headingId)}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              confirmOverwriteEdits,
              detailLevel: options.detailLevel,
              includeAddedExplanations: options.includeAddedExplanations,
            }),
          },
        );
        return readApiJson(response);
      };

      let raw: unknown;
      try {
        raw = await attempt(false);
      } catch (caught) {
        if (
          caught instanceof NotesApiError &&
          caught.code === "CONFIRM_OVERWRITE_EDITS"
        ) {
          if (!window.confirm(fa.notes.regenerateSectionConfirm)) return;
          raw = await attempt(true);
        } else {
          throw caught;
        }
      }
      const result = parseSectionResponse(raw);
      setData((previous) =>
        previous
          ? {
              ...previous,
              note: result.note,
              version: result.version,
              document: result.document,
              hasEdits: hasUserEdits(result.document.blocks),
            }
          : previous,
      );
      setQuality((previous) => ({
        warnings: result.warnings,
        coverageRatio: previous?.coverageRatio ?? null,
        addedRatio: previous?.addedRatio ?? null,
      }));
      toast({ title: fa.notes.regenerateDone, variant: "success" });
    } catch (caught) {
      toast({
        title: fa.notes.regenerateSection,
        description: errorMessage(caught),
        variant: "danger",
      });
    } finally {
      setRegeneratingSectionId(null);
    }
  }

  async function deleteNote(): Promise<void> {
    const noteId = data?.note?.id;
    if (!noteId) return;
    if (!window.confirm(fa.notes.deleteConfirm)) return;
    try {
      const response = await fetch(`/api/v1/notes/${noteId}`, {
        method: "DELETE",
      });
      await readApiJson(response);
      setData((previous) =>
        previous
          ? {
              ...previous,
              note: null,
              version: null,
              document: null,
              hasEdits: false,
              latestRun: null,
            }
          : previous,
      );
      setQuality(null);
      setEditMode(false);
      toast({ title: fa.notes.deleted, variant: "success" });
    } catch (caught) {
      toast({
        title: fa.notes.deleteNote,
        description: errorMessage(caught),
        variant: "danger",
      });
    }
  }

  function handleRestored(result: VersionDetailResponse): void {
    setData((previous) =>
      previous
        ? {
            ...previous,
            version: result.version,
            document: result.document,
            note: previous.note
              ? { ...previous.note, currentVersionId: result.version.id }
              : null,
            hasEdits: hasUserEdits(result.document.blocks),
          }
        : previous,
    );
    setQuality(readQuality(result.version.metadata));
    setEditMode(false);
    toast({ title: fa.notes.restored, variant: "success" });
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <ErrorState
        title={fa.notes.title}
        body={loadError ?? fa.errors.internal}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            {fa.common.retry}
          </Button>
        }
      />
    );
  }

  if (!data.document || !data.note) {
    return (
      <Card className="space-y-4">
        <EmptyState
          icon={BookOpen}
          title={fa.notes.emptyTitle}
          body={
            data.transcriptReady
              ? fa.notes.emptyBody
              : fa.notes.transcriptNeeded
          }
        />
        {data.transcriptReady && (
          <GeneratePanel
            options={options}
            onOptionsChange={setOptions}
            consentGiven={data.consentGiven}
            hasEdits={false}
            generating={generating}
            elapsedSeconds={elapsed}
            error={genError}
            onGenerate={(consent, confirmOverwriteEdits) => {
              void generate(consent, confirmOverwriteEdits);
            }}
          />
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <NoteReader
        note={data.note}
        document={data.document}
        version={data.version}
        editMode={editMode}
        showSources={showSources}
        quality={quality}
        regeneratingSectionId={regeneratingSectionId}
        onToggleEditMode={() => {
          setEditMode((current) => !current);
        }}
        onToggleSources={() => {
          setShowSources((current) => !current);
        }}
        onOpenVersions={() => {
          setVersionsOpen(true);
        }}
        onOpenRegenerate={() => {
          setGenError(null);
          setRegenOpen(true);
        }}
        onPrint={() => {
          window.print();
        }}
        onDelete={() => {
          void deleteNote();
        }}
        onEditBlock={(block) => {
          setBlockError(null);
          setEditingBlock(block);
        }}
        onRegenerateSection={(headingId) => {
          void requestSectionRegeneration(headingId);
        }}
      />

      <EditBlockDialog
        block={editingBlock}
        saving={savingBlock}
        error={blockError}
        onClose={() => {
          setEditingBlock(null);
          setBlockError(null);
        }}
        onSave={(block) => {
          void saveBlock(block);
        }}
      />

      <VersionHistorySheet
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        noteId={data.note.id}
        currentVersionId={data.note.currentVersionId}
        onRestored={handleRestored}
      />

      <Dialog
        open={regenOpen}
        onOpenChange={(open) => {
          if (!generating) setRegenOpen(open);
        }}
        title={fa.notes.regenerate}
        description={fa.notes.optionsHint}
        closeLabel={fa.common.close}
      >
        <GeneratePanel
          options={options}
          onOptionsChange={setOptions}
          consentGiven={data.consentGiven}
          hasEdits={data.hasEdits}
          generating={generating}
          elapsedSeconds={elapsed}
          error={genError}
          submitLabel={fa.notes.regenerate}
          onGenerate={(consent, confirmOverwriteEdits) => {
            void generate(consent, confirmOverwriteEdits);
          }}
          onCancel={() => {
            setRegenOpen(false);
          }}
        />
      </Dialog>
    </div>
  );
}
