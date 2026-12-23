"use client";

import { useRef, useState } from "react";
import { CloudUpload, FileAudio, Trash2, Upload } from "lucide-react";
import { Button, Card, Dialog, Progress } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ApiClientError } from "@/lib/api-client";
import { formatBytes, formatClock, formatNumber } from "./format";
import { Recorder } from "./recorder";
import type { AudioState } from "./types";
import {
  abortPendingUpload,
  uploadLectureAudio,
  validateFileForUpload,
} from "./upload-client";

interface UploadPanelProps {
  lectureId: string;
  audioState: AudioState;
  onChanged: () => Promise<void>;
}

function errorText(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.detail?.upload ?? error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fa.errors.internal;
}

export function UploadPanel({
  lectureId,
  audioState,
  onChanged,
}: UploadPanelProps): React.JSX.Element {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pending = audioState.pending;
  const uploadedAudio = audioState.audio;

  async function uploadInternal(file: File): Promise<void> {
    validateFileForUpload(file);
    await uploadLectureAudio(lectureId, file, pending, {
      onProgress: (percent) => {
        setProgress(percent);
      },
      onRetry: () => {
        setRetrying(true);
      },
    });
    setRetrying(false);
    setProgress(100);
    await onChanged();
  }

  async function handleSelectedFile(file: File): Promise<void> {
    setUploading(true);
    setError(null);
    setRetrying(false);
    setProgress(0);
    try {
      await uploadInternal(file);
    } catch (caught) {
      setError(errorText(caught));
      // Refresh so a partially uploaded file shows its resumable pending card.
      await onChanged().catch(() => undefined);
    } finally {
      setUploading(false);
      setRetrying(false);
    }
  }

  async function handleRecordingReady(file: File): Promise<void> {
    // Errors propagate to Recorder so the stored recording is kept for retry.
    await uploadInternal(file);
  }

  async function discardPending(): Promise<void> {
    if (!pending) return;
    setDiscarding(true);
    setError(null);
    try {
      await abortPendingUpload(lectureId, pending.audioFileId);
      setDiscardOpen(false);
      await onChanged();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setDiscarding(false);
    }
  }

  if (uploadedAudio) {
    return (
      <Card className="print-hide">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
            <FileAudio size={20} strokeWidth={1.5} aria-hidden />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="font-display text-lg font-semibold text-fg">
              {fa.lecture.upload.readyTitle}
            </h2>
            <p className="text-sm text-fg-secondary">
              {fa.lecture.upload.readyBody}
            </p>
            <p className="truncate text-xs text-fg-muted">
              {uploadedAudio.originalFilename ?? ""}
              {" · "}
              {formatBytes(uploadedAudio.sizeBytes)}
              {uploadedAudio.durationMs !== null && (
                <>
                  {" · "}
                  {formatClock(uploadedAudio.durationMs)}
                </>
              )}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (pending) {
    return (
      <div className="space-y-4">
        <Card className="space-y-4 print-hide">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-fg">
              <Upload
                size={20}
                strokeWidth={1.5}
                aria-hidden
                className="text-accent"
              />
              {fa.lecture.upload.pendingTitle}
            </h2>
            <p className="text-sm text-fg-secondary">
              {fa.lecture.upload.pendingBody}
            </p>
          </div>

          <dl className="grid gap-2 rounded-md bg-surface-2 p-3 text-sm sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-xs text-fg-muted">
                {fa.lecture.upload.pendingName}
              </dt>
              <dd className="truncate font-medium text-fg" dir="ltr">
                {pending.originalFilename ?? ""}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">
                {fa.lecture.upload.pendingSize}
              </dt>
              <dd className="font-medium text-fg">
                {formatBytes(pending.sizeBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">
                {fa.lecture.upload.pendingParts}
              </dt>
              <dd className="font-medium text-fg">
                {formatNumber(pending.uploadedParts.length)}
                {" / "}
                {formatNumber(pending.partsCount)}
              </dd>
            </div>
          </dl>

          {uploading && (
            <div className="space-y-2">
              <Progress
                value={progress}
                label={fa.lecture.upload.progressLabel}
              />
              <p className="text-xs text-fg-secondary" role="status">
                {retrying
                  ? fa.lecture.upload.networkRetry
                  : progress >= 100
                    ? fa.lecture.upload.finishing
                    : `${fa.lecture.upload.uploading} ${formatNumber(progress)}٪`}
              </p>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id={`resume-audio-${lectureId}`}
              type="file"
              accept=".m4a,.mp3,.wav,.ogg,.webm,.aac,.mp4,.flac,audio/*"
              className="sr-only"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void handleSelectedFile(file);
              }}
            />
            <Button
              onClick={() => {
                inputRef.current?.click();
              }}
              loading={uploading}
              disabled={discarding}
            >
              <Upload size={16} strokeWidth={1.5} aria-hidden />
              {fa.lecture.upload.resumeChoose}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setDiscardOpen(true);
              }}
              disabled={uploading || discarding}
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden />
              {fa.lecture.upload.discardPending}
            </Button>
          </div>
          <p className="text-xs text-fg-muted">
            {fa.lecture.upload.acceptedFormats}
          </p>
        </Card>

        <Dialog
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          title={fa.lecture.upload.discardConfirmTitle}
          description={fa.lecture.upload.discardConfirmBody}
          closeLabel={fa.common.close}
        >
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setDiscardOpen(false);
              }}
              disabled={discarding}
            >
              {fa.common.cancel}
            </Button>
            <Button
              variant="danger"
              loading={discarding}
              onClick={() => {
                void discardPending();
              }}
            >
              {fa.lecture.upload.discardPending}
            </Button>
          </div>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-4 print-hide">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-fg">
            {fa.lecture.upload.title}
          </h2>
          <p className="text-sm text-fg-secondary">{fa.lecture.upload.hint}</p>
        </div>

        {uploading && (
          <div className="space-y-2">
            <Progress
              value={progress}
              label={fa.lecture.upload.progressLabel}
            />
            <p className="text-xs text-fg-secondary" role="status">
              {retrying
                ? fa.lecture.upload.networkRetry
                : progress >= 100
                  ? fa.lecture.upload.finishing
                  : `${fa.lecture.upload.uploading} ${formatNumber(progress)}٪`}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={inputRef}
            id={`audio-file-${lectureId}`}
            type="file"
            accept=".m4a,.mp3,.wav,.ogg,.webm,.aac,.mp4,.flac,audio/*"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleSelectedFile(file);
            }}
          />
          <Button
            onClick={() => {
              inputRef.current?.click();
            }}
            loading={uploading}
          >
            <CloudUpload size={18} strokeWidth={1.5} aria-hidden />
            {fa.lecture.upload.chooseFile}
          </Button>
          <p className="text-xs text-fg-muted">
            {fa.lecture.upload.acceptedFormats}
          </p>
        </div>
      </Card>

      <Recorder
        lectureId={lectureId}
        disabled={uploading}
        onRecordingReady={handleRecordingReady}
      />
    </div>
  );
}
