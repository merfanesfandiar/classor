"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Pencil, Play, RefreshCw, X } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Skeleton,
  Textarea,
  cn,
  useToast,
} from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ApiClientError, apiGet, apiPatch } from "@/lib/api-client";
import { formatClock } from "./format";
import type { TranscriptSegmentItem, TranscriptVersion } from "./types";

interface TranscriptPanelProps {
  lectureId: string;
  lectureStatus: string;
  audioAvailable: boolean;
  refreshToken: string;
}

function errorText(caught: unknown, fallback: string): string {
  return caught instanceof ApiClientError ? caught.message : fallback;
}

const SIGNED_PLAYBACK_REFRESH_MS = 240_000;

function isSignedPlaybackStale(fetchedAtMs: number): boolean {
  return Date.now() - fetchedAtMs > SIGNED_PLAYBACK_REFRESH_MS;
}

export function TranscriptPanel({
  lectureId,
  lectureStatus,
  audioAvailable,
  refreshToken,
}: TranscriptPanelProps): React.JSX.Element {
  const { toast } = useToast();
  const [version, setVersion] = useState<"corrected" | "raw">("corrected");
  const [transcript, setTranscript] = useState<TranscriptVersion | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFetchedAtRef = useRef<number>(0);
  const pendingSeekRef = useRef<number | null>(null);
  const pendingPlayRef = useRef<boolean>(false);
  const reloadingAudioRef = useRef<boolean>(false);

  const loadTranscript = useCallback(async (): Promise<void> => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiGet<{ transcript: TranscriptVersion | null }>(
        `/api/v1/lectures/${lectureId}/transcript?version=${version}`,
      );
      setTranscript(data.transcript);
    } catch (caught) {
      setLoadError(errorText(caught, fa.transcript.loadFailed));
    } finally {
      setLoading(false);
    }
  }, [lectureId, version]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void loadTranscript();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [loadTranscript, refreshToken]);

  useEffect(() => {
    const handle = setTimeout(() => {
      setEditingId(null);
      setDraft("");
      setSaveError(null);
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [version]);

  const loadAudioUrl = useCallback(
    async (
      options: { seekMs?: number; autoplay?: boolean } = {},
    ): Promise<void> => {
      if (!audioAvailable) return;
      if (options.seekMs !== undefined) pendingSeekRef.current = options.seekMs;
      if (options.autoplay) pendingPlayRef.current = true;
      setAudioLoading(true);
      setAudioError(null);
      try {
        const data = await apiGet<{ url: string }>(
          `/api/v1/lectures/${lectureId}/audio/playback`,
        );
        audioFetchedAtRef.current = Date.now();
        setAudioUrl(data.url);
      } catch (caught) {
        setAudioError(errorText(caught, fa.transcript.playbackError));
        pendingSeekRef.current = null;
        pendingPlayRef.current = false;
      } finally {
        setAudioLoading(false);
      }
    },
    [audioAvailable, lectureId],
  );

  useEffect(() => {
    if (!audioAvailable) return;
    const handle = setTimeout(() => {
      void loadAudioUrl();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [audioAvailable, loadAudioUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    const seekMs = pendingSeekRef.current;
    const shouldPlay = pendingPlayRef.current;
    pendingSeekRef.current = null;
    pendingPlayRef.current = false;
    const apply = (): void => {
      if (seekMs !== null) audio.currentTime = seekMs / 1000;
      if (shouldPlay) {
        void audio.play().catch(() => {
          setAudioError(fa.transcript.playbackError);
        });
      }
    };
    if (audio.readyState >= 1) {
      apply();
    } else {
      const onLoaded = (): void => {
        audio.removeEventListener("loadedmetadata", onLoaded);
        apply();
      };
      audio.addEventListener("loadedmetadata", onLoaded);
      audio.load();
      return () => {
        audio.removeEventListener("loadedmetadata", onLoaded);
      };
    }
    return undefined;
  }, [audioUrl]);

  const handleAudioError = useCallback((): void => {
    if (reloadingAudioRef.current || !audioAvailable) return;
    reloadingAudioRef.current = true;
    const audio = audioRef.current;
    const resumeMs =
      audio && Number.isFinite(audio.currentTime)
        ? audio.currentTime * 1000
        : 0;
    const wasPlaying = audio ? !audio.paused : false;
    void loadAudioUrl({ seekMs: resumeMs, autoplay: wasPlaying }).finally(
      () => {
        reloadingAudioRef.current = false;
      },
    );
  }, [audioAvailable, loadAudioUrl]);

  const handleSeeking = useCallback((): void => {
    if (!audioUrl || !audioAvailable) return;
    if (!isSignedPlaybackStale(audioFetchedAtRef.current)) return;
    // Signed playback URLs are short-lived; refresh before a late seek fails.
    if (reloadingAudioRef.current) return;
    reloadingAudioRef.current = true;
    const audio = audioRef.current;
    const targetMs = audio ? audio.currentTime * 1000 : 0;
    void loadAudioUrl({ seekMs: targetMs }).finally(() => {
      reloadingAudioRef.current = false;
    });
  }, [audioAvailable, audioUrl, loadAudioUrl]);

  function playFrom(segment: TranscriptSegmentItem): void {
    const audio = audioRef.current;
    if (!audioUrl || isSignedPlaybackStale(audioFetchedAtRef.current)) {
      void loadAudioUrl({ seekMs: segment.startMs, autoplay: true });
      return;
    }
    if (!audio) return;
    audio.currentTime = segment.startMs / 1000;
    setActiveSegmentId(segment.id);
    void audio.play().catch(() => {
      setAudioError(fa.transcript.playbackError);
    });
  }

  function handleTimeUpdate(): void {
    const audio = audioRef.current;
    if (!audio || !transcript) return;
    const currentMs = audio.currentTime * 1000;
    let active: TranscriptSegmentItem | null = null;
    for (const segment of transcript.segments) {
      if (segment.startMs <= currentMs) active = segment;
      else break;
    }
    const nextId = active?.id ?? null;
    setActiveSegmentId((previous) => (previous === nextId ? previous : nextId));
  }

  async function saveEdit(segmentId: string): Promise<void> {
    const text = draft.trim();
    if (!text) {
      setSaveError(fa.errors.validation);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const result = await apiPatch<{ segment: TranscriptSegmentItem }>(
        `/api/v1/lectures/${lectureId}/transcript/segments/${segmentId}`,
        { text },
      );
      setTranscript((current) =>
        current
          ? {
              ...current,
              segments: current.segments.map((segment) =>
                segment.id === segmentId ? result.segment : segment,
              ),
            }
          : current,
      );
      setEditingId(null);
      setDraft("");
      toast({ title: fa.transcript.saved, variant: "success" });
    } catch (caught) {
      setSaveError(errorText(caught, fa.transcript.saveFailed));
    } finally {
      setSaving(false);
    }
  }

  const isCorrected = version === "corrected";
  const segments = transcript?.segments ?? [];

  return (
    <Card className="space-y-4 print-hide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-fg">
          {fa.transcript.title}
        </h2>
        <div
          role="group"
          aria-label={fa.transcript.versionLabel}
          className="flex rounded-md border border-border bg-surface-2 p-0.5"
        >
          {(
            [
              ["corrected", fa.transcript.corrected],
              ["raw", fa.transcript.raw],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={version === value}
              onClick={() => {
                setVersion(value);
              }}
              className={cn(
                "rounded-sm px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                version === value
                  ? "bg-surface text-fg shadow-1"
                  : "text-fg-secondary hover:text-fg",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!isCorrected && (
        <p className="rounded-sm bg-info-soft px-3 py-2 text-xs leading-6 text-info">
          {fa.transcript.rawNotice}
        </p>
      )}

      {audioAvailable && (
        <div className="space-y-2 rounded-md border border-border bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-secondary">
              {fa.transcript.audioTitle}
            </span>
            {audioLoading && (
              <span className="text-xs text-fg-muted">{fa.common.loading}</span>
            )}
          </div>
          {audioUrl ? (
            <audio
              ref={audioRef}
              src={audioUrl}
              controls
              preload="metadata"
              className="w-full"
              onTimeUpdate={handleTimeUpdate}
              onSeeking={handleSeeking}
              onError={handleAudioError}
              onPause={() => {
                setActiveSegmentId(null);
              }}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={audioLoading}
                onClick={() => {
                  void loadAudioUrl();
                }}
              >
                <Play size={14} strokeWidth={1.5} aria-hidden />
                {fa.transcript.playFromHere}
              </Button>
            </div>
          )}
          {audioError && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-danger">
              <span role="alert">{audioError}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void loadAudioUrl();
                }}
              >
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                {fa.common.retry}
              </Button>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div
          className="space-y-3"
          aria-busy="true"
          aria-label={fa.transcript.loading}
        >
          <Skeleton className="h-5 w-11/12" />
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-5 w-10/12" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      )}

      {!loading && loadError && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-danger">
          <span role="alert">{loadError}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void loadTranscript();
            }}
          >
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
            {fa.common.retry}
          </Button>
        </div>
      )}

      {!loading && !loadError && !transcript && (
        <p className="text-sm text-fg-secondary">
          {lectureStatus === "ready"
            ? fa.transcript.empty
            : fa.lecture.processing.transcriptPending}
        </p>
      )}

      {!loading && !loadError && transcript && segments.length === 0 && (
        <p className="text-sm text-fg-secondary">{fa.transcript.noSegments}</p>
      )}

      {!loading && !loadError && segments.length > 0 && (
        <ol className="font-reading space-y-2">
          {segments.map((segment) => {
            const active = activeSegmentId === segment.id;
            const editing = editingId === segment.id;
            const lineId = `segment-${segment.id}`;
            return (
              <li
                key={segment.id}
                className={cn(
                  "group rounded-md border border-transparent px-3 py-2 transition-colors duration-[var(--duration-fast)]",
                  active && "border-accent/50 bg-accent-soft/60",
                  segment.uncertain && !active && "bg-warning-soft",
                  segment.edited && "border-s-2 border-accent-fill",
                )}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playFrom(segment);
                    }}
                    aria-label={`${fa.transcript.playFromHere} ${formatClock(segment.startMs)}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-surface-2 px-2 text-xs text-fg-secondary transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    <Play size={13} strokeWidth={2} aria-hidden />
                    <span className="tabular-nums">
                      {formatClock(segment.startMs)}
                    </span>
                  </button>
                  {segment.uncertain && (
                    <Badge variant="warning">
                      <AlertTriangle size={12} strokeWidth={1.5} aria-hidden />
                      {fa.transcript.uncertain}
                    </Badge>
                  )}
                  {segment.edited && (
                    <Badge variant="accent">{fa.transcript.editedByYou}</Badge>
                  )}
                  <span className="ms-auto text-xs text-fg-muted tabular-nums">
                    {formatClock(segment.endMs)}
                  </span>
                  {isCorrected && !editing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(segment.id);
                        setDraft(segment.text);
                        setSaveError(null);
                      }}
                      aria-label={fa.transcript.edit}
                      title={fa.transcript.edit}
                      className="inline-flex size-8 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <Pencil size={14} strokeWidth={1.5} aria-hidden />
                    </button>
                  )}
                </div>

                {editing ? (
                  <div className="space-y-2">
                    <Textarea
                      aria-label={fa.transcript.editLabel}
                      value={draft}
                      rows={3}
                      onChange={(event) => {
                        setDraft(event.target.value);
                      }}
                      invalid={Boolean(saveError)}
                    />
                    <p className="text-xs text-fg-muted">
                      {fa.transcript.editingHint}
                    </p>
                    {saveError && (
                      <p role="alert" className="text-xs text-danger">
                        {saveError}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        loading={saving}
                        onClick={() => {
                          void saveEdit(segment.id);
                        }}
                      >
                        <Check size={14} strokeWidth={2} aria-hidden />
                        {fa.transcript.save}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() => {
                          setEditingId(null);
                          setDraft("");
                          setSaveError(null);
                        }}
                      >
                        <X size={14} strokeWidth={2} aria-hidden />
                        {fa.transcript.cancel}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p
                    id={lineId}
                    className="leading-8 text-fg"
                    title={
                      segment.uncertain
                        ? fa.transcript.uncertainHint
                        : undefined
                    }
                  >
                    {segment.text}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
