"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  ErrorState,
  Skeleton,
  Tabs,
  type TabItem,
} from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ApiClientError, apiDelete, apiGet } from "@/lib/api-client";
import { NotesTab } from "@/components/notes/notes-tab";
import { ProcessingStepper } from "./processing-stepper";
import { TranscriptPanel } from "./transcript-panel";
import { UploadPanel } from "./upload-panel";
import type { AudioState, LectureSummary } from "./types";
import { isActiveStatus } from "./types";
import { lectureStatusLabel, lectureStatusVariant } from "./labels";

interface LectureWorkspaceProps {
  lectureId: string;
  courseTitle: string;
}

interface LectureResponse {
  lecture: LectureSummary;
  audio: AudioState["audio"];
  job: AudioState["job"];
}

export function LectureWorkspace({
  lectureId,
  courseTitle,
}: LectureWorkspaceProps): React.JSX.Element {
  const router = useRouter();
  const [lecture, setLecture] = useState<LectureSummary | null>(null);
  const [audioState, setAudioState] = useState<AudioState>({
    audio: null,
    pending: null,
    job: null,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const loadAll = useCallback(async (): Promise<void> => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const [lectureData, audioData] = await Promise.all([
        apiGet<LectureResponse>(`/api/v1/lectures/${lectureId}`),
        apiGet<AudioState>(`/api/v1/lectures/${lectureId}/audio`),
      ]);
      setLecture(lectureData.lecture);
      setAudioState({
        audio: audioData.audio ?? lectureData.audio,
        pending: audioData.pending,
        job: audioData.job ?? lectureData.job,
      });
      setLoadError(null);
    } catch (caught) {
      setLoadError(
        caught instanceof ApiClientError ? caught.message : fa.errors.internal,
      );
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [lectureId]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [loadAll]);

  const active =
    isActiveStatus(lecture?.status) ||
    isActiveStatus(audioState.job?.status) ||
    audioState.pending !== null;

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => {
      void loadAll();
    }, 2_000);
    return () => {
      clearInterval(interval);
    };
  }, [active, loadAll]);

  async function deleteLecture(): Promise<void> {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/v1/lectures/${lectureId}`);
      setDeleteOpen(false);
      router.push("/dashboard");
      router.refresh();
    } catch (caught) {
      setDeleteError(
        caught instanceof ApiClientError ? caught.message : fa.errors.internal,
      );
    } finally {
      setDeleting(false);
    }
  }

  if (loading && !lecture) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!lecture) {
    return (
      <ErrorState
        title={fa.errors.internal}
        body={loadError ?? fa.errors.internal}
        action={
          <Button
            onClick={() => {
              void loadAll();
            }}
          >
            {fa.common.retry}
          </Button>
        }
      />
    );
  }

  const hasAudio = audioState.audio !== null;
  const jobStatus = audioState.job?.status ?? lecture.status;
  const transcriptTab: TabItem = {
    value: "transcript",
    label: fa.notes.tabs.transcript,
    forceMount: true,
    content: (
      <TranscriptPanel
        lectureId={lectureId}
        lectureStatus={lecture.status}
        audioAvailable={hasAudio && lecture.audioDeletedAt === null}
        refreshToken={`${lecture.status}:${jobStatus}`}
      />
    ),
  };
  const notesTab: TabItem = {
    value: "notes",
    label: fa.notes.tabs.notes,
    forceMount: true,
    content: <NotesTab lectureId={lectureId} />,
  };

  return (
    <div className="space-y-6">
      <header className="space-y-3 print-hide">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-fg-secondary transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
          {fa.lecture.backToDashboard}
        </Link>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-fg-muted">{courseTitle}</p>
            <h1 className="font-display text-xl font-semibold text-fg">
              {lecture.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={lectureStatusVariant(lecture.status)}>
                {lectureStatusLabel(lecture.status)}
              </Badge>
              {lecture.durationMs !== null && (
                <span className="text-xs text-fg-muted">
                  {fa.lecture.processing.duration}:{" "}
                  {new Intl.NumberFormat("fa-IR").format(
                    Math.max(1, Math.round(lecture.durationMs / 60_000)),
                  )}{" "}
                  {fa.dashboard.minuteUnit}
                </span>
              )}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDeleteOpen(true);
              setDeleteError(null);
            }}
            aria-label={fa.lecture.delete}
          >
            <Trash2 size={16} strokeWidth={1.5} aria-hidden />
            {fa.lecture.delete}
          </Button>
        </div>
      </header>

      {!hasAudio && (
        <UploadPanel
          lectureId={lectureId}
          audioState={audioState}
          onChanged={loadAll}
        />
      )}

      {hasAudio && (
        <>
          <ProcessingStepper
            lectureId={lectureId}
            lectureStatus={lecture.status}
            job={audioState.job}
            onChanged={loadAll}
          />
          <Tabs items={[transcriptTab, notesTab]} defaultValue="transcript" />
        </>
      )}

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={fa.lecture.deleteDialog.title}
        description={fa.lecture.deleteDialog.body}
        closeLabel={fa.common.close}
      >
        {deleteError && (
          <p role="alert" className="mb-3 text-sm text-danger">
            {deleteError}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setDeleteOpen(false);
            }}
            disabled={deleting}
          >
            {fa.lecture.deleteDialog.cancel}
          </Button>
          <Button
            variant="danger"
            loading={deleting}
            onClick={() => {
              void deleteLecture();
            }}
          >
            {fa.lecture.deleteDialog.confirm}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
