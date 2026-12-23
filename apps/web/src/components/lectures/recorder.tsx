"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2, Upload } from "lucide-react";
import { Button, Card } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { formatBytes, formatClock } from "./format";
import {
  deleteStoredRecording,
  readStoredRecording,
  saveRecordingChunk,
  type StoredRecording,
} from "./recorder-store";

interface RecorderProps {
  lectureId: string;
  disabled?: boolean;
  onRecordingReady: (file: File) => Promise<void>;
}

type RecorderState =
  | "checking"
  | "unsupported"
  | "insecure"
  | "idle"
  | "requesting"
  | "recording"
  | "paused"
  | "finalizing";

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
] as const;

function chooseMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const candidate of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "";
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}

function storedRecordingToFile(record: StoredRecording): File {
  const mimeType = record.mimeType || "audio/webm";
  const extension = extensionForMime(mimeType);
  const blob = new Blob(record.chunks, { type: mimeType });
  return new File(
    [blob],
    `lecture-${record.lectureId.slice(0, 8)}.${extension}`,
    {
      type: mimeType,
    },
  );
}

function recordingSize(record: StoredRecording): number {
  return record.chunks.reduce((total, chunk) => total + chunk.size, 0);
}

export function Recorder({
  lectureId,
  disabled = false,
  onRecordingReady,
}: RecorderProps): React.JSX.Element {
  const [state, setState] = useState<RecorderState>("checking");
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stored, setStored] = useState<StoredRecording | null>(null);
  const [recoverBusy, setRecoverBusy] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef<string>("");
  const startedAtRef = useRef<number>(0);
  const pausedTotalRef = useRef<number>(0);
  const pauseStartedRef = useRef<number | null>(null);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const uploadResolveRef = useRef<((file: File) => Promise<void>) | null>(null);

  const refreshStored = useCallback(async (): Promise<void> => {
    const record = await readStoredRecording(lectureId);
    setStored(record && record.chunks.length > 0 ? record : null);
  }, [lectureId]);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (typeof window === "undefined") return;
      if (!window.isSecureContext) {
        setState("insecure");
        return;
      }
      const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
      if (
        typeof MediaRecorder === "undefined" ||
        typeof mediaDevices?.getUserMedia !== "function"
      ) {
        setState("unsupported");
        return;
      }
      setState("idle");
      void refreshStored();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [refreshStored]);

  useEffect(() => {
    if (state !== "recording") return;
    const timer = setInterval(() => {
      if (pauseStartedRef.current !== null) return;
      setElapsedMs(Date.now() - startedAtRef.current - pausedTotalRef.current);
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [state]);

  useEffect(() => {
    return () => {
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
      void wakeLockRef.current?.release().catch(() => undefined);
    };
  }, []);

  const finalizeFromChunks = useCallback(
    async (chunks: Blob[], mimeType: string): Promise<void> => {
      if (chunks.length === 0) {
        setError(fa.lecture.recorder.recordingFailed);
        setState("idle");
        return;
      }
      const extension = extensionForMime(mimeType);
      const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
      if (blob.size < 1) {
        setError(fa.lecture.recorder.recordingFailed);
        setState("idle");
        return;
      }
      const file = new File(
        [blob],
        `lecture-${lectureId.slice(0, 8)}.${extension}`,
        { type: blob.type || "audio/webm" },
      );
      try {
        await uploadResolveRef.current?.(file);
        await deleteStoredRecording(lectureId);
        setStored(null);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : fa.errors.internal);
        void refreshStored();
      } finally {
        setState("idle");
      }
    },
    [lectureId, refreshStored],
  );

  async function startRecording(): Promise<void> {
    setError(null);
    setState("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      const mimeType = chooseMimeType();
      mimeRef.current = mimeType;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      pausedTotalRef.current = 0;
      pauseStartedRef.current = null;
      setElapsedMs(0);
      uploadResolveRef.current = onRecordingReady;

      recorder.ondataavailable = (event) => {
        if (event.data.size === 0) return;
        chunksRef.current.push(event.data);
        const chunk = event.data;
        writeQueueRef.current = writeQueueRef.current.then(() =>
          saveRecordingChunk(
            lectureId,
            mimeRef.current || chunk.type || "audio/webm",
            chunk,
            startedAtRef.current,
          ),
        );
      };
      recorder.onerror = () => {
        setError(fa.lecture.recorder.recordingFailed);
      };
      recorder.onstop = () => {
        streamRef.current?.getTracks().forEach((track) => {
          track.stop();
        });
        streamRef.current = null;
        void wakeLockRef.current?.release().catch(() => undefined);
        wakeLockRef.current = null;
        const chunks = chunksRef.current;
        const mimeType = mimeRef.current || recorder.mimeType || "audio/webm";
        setState("finalizing");
        void writeQueueRef.current.then(() =>
          finalizeFromChunks(chunks, mimeType),
        );
      };

      const wakeLock = (
        navigator as unknown as {
          wakeLock?: {
            request: (
              type: "screen",
            ) => Promise<{ release: () => Promise<void> }>;
          };
        }
      ).wakeLock;
      if (wakeLock) {
        wakeLock
          .request("screen")
          .then((lock) => {
            wakeLockRef.current = lock;
          })
          .catch(() => undefined);
      }

      recorder.start(5_000);
      setState("recording");
    } catch (caught) {
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
      streamRef.current = null;
      const name = caught instanceof DOMException ? caught.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? fa.lecture.recorder.micDenied
          : fa.lecture.recorder.recordingFailed,
      );
      setState("idle");
    }
  }

  function stopRecording(): void {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    if (recorder.state === "paused" && pauseStartedRef.current !== null) {
      pausedTotalRef.current += Date.now() - pauseStartedRef.current;
      pauseStartedRef.current = null;
    }
    setState("finalizing");
    recorder.stop();
  }

  function togglePause(): void {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      pauseStartedRef.current = Date.now();
      setElapsedMs(
        pauseStartedRef.current - startedAtRef.current - pausedTotalRef.current,
      );
      setState("paused");
      return;
    }
    if (recorder.state === "paused" && pauseStartedRef.current !== null) {
      pausedTotalRef.current += Date.now() - pauseStartedRef.current;
      pauseStartedRef.current = null;
      recorder.resume();
      setState("recording");
    }
  }

  async function uploadStored(): Promise<void> {
    if (!stored) return;
    setRecoverBusy(true);
    setError(null);
    try {
      const file = storedRecordingToFile(stored);
      await onRecordingReady(file);
      await deleteStoredRecording(lectureId);
      setStored(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : fa.errors.internal);
      await refreshStored();
    } finally {
      setRecoverBusy(false);
    }
  }

  async function discardStored(): Promise<void> {
    setRecoverBusy(true);
    try {
      await deleteStoredRecording(lectureId);
      setStored(null);
    } finally {
      setRecoverBusy(false);
    }
  }

  if (state === "checking") {
    return (
      <Card aria-busy="true">
        <p className="text-sm text-fg-secondary">{fa.common.loading}</p>
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-fg">
          <Mic
            size={20}
            strokeWidth={1.5}
            aria-hidden
            className="text-accent"
          />
          {fa.lecture.recorder.title}
        </h2>
        <p className="text-sm text-fg-secondary">
          {fa.lecture.recorder.subtitle}
        </p>
      </div>

      {stored && state === "idle" && (
        <div className="space-y-3 rounded-md border border-warning/40 bg-warning-soft p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-fg">
              {fa.lecture.recorder.recoverTitle}
            </p>
            <p className="text-sm text-fg-secondary">
              {fa.lecture.recorder.recoverBody}
            </p>
            <p className="text-xs text-fg-secondary">
              {fa.lecture.recorder.duration}:{" "}
              {formatClock(Math.max(0, stored.updatedAt - stored.startedAt))}
              {" · "}
              {fa.lecture.recorder.size}: {formatBytes(recordingSize(stored))}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                void uploadStored();
              }}
              loading={recoverBusy}
              disabled={disabled}
            >
              <Upload size={16} strokeWidth={1.5} aria-hidden />
              {fa.lecture.recorder.recoverUpload}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                void discardStored();
              }}
              disabled={recoverBusy || disabled}
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden />
              {fa.lecture.recorder.recoverDiscard}
            </Button>
          </div>
        </div>
      )}

      {state === "unsupported" && (
        <p className="text-sm text-fg-secondary">
          {fa.lecture.recorder.notSupported}
        </p>
      )}
      {state === "insecure" && (
        <p className="text-sm text-fg-secondary">
          {fa.lecture.recorder.insecure}
        </p>
      )}

      {(state === "idle" ||
        state === "requesting" ||
        state === "recording" ||
        state === "paused" ||
        state === "finalizing") &&
        !stored && (
          <div className="space-y-3">
            {(state === "recording" || state === "paused") && (
              <div className="flex items-center gap-3 rounded-md bg-surface-2 px-4 py-3">
                <span
                  aria-hidden
                  className={
                    state === "recording"
                      ? "size-3 animate-pulse rounded-full bg-danger motion-reduce:animate-none"
                      : "size-3 rounded-full bg-fg-muted"
                  }
                />
                <span className="text-sm font-medium text-fg">
                  {state === "recording"
                    ? fa.lecture.recorder.recording
                    : fa.lecture.recorder.paused}
                </span>
                <span className="ms-auto font-mono text-sm tabular-nums text-fg-secondary">
                  {formatClock(elapsedMs)}
                </span>
              </div>
            )}
            {state === "finalizing" && (
              <p className="text-sm text-fg-secondary">
                {fa.lecture.recorder.saveReady}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {(state === "idle" || state === "requesting") && (
                <Button
                  onClick={() => {
                    void startRecording();
                  }}
                  loading={state === "requesting"}
                  disabled={disabled}
                >
                  <Mic size={16} strokeWidth={1.5} aria-hidden />
                  {fa.lecture.recorder.start}
                </Button>
              )}
              {(state === "recording" || state === "paused") && (
                <>
                  <Button
                    variant="secondary"
                    onClick={togglePause}
                    disabled={disabled}
                  >
                    {state === "recording"
                      ? fa.lecture.recorder.pause
                      : fa.lecture.recorder.resume}
                  </Button>
                  <Button
                    variant="danger"
                    onClick={stopRecording}
                    disabled={disabled}
                  >
                    <Square size={16} strokeWidth={1.5} aria-hidden />
                    {fa.lecture.recorder.stop}
                  </Button>
                </>
              )}
            </div>
            {(state === "recording" || state === "paused") && (
              <p className="text-xs text-fg-muted">
                {fa.lecture.recorder.savedLocally}
              </p>
            )}
          </div>
        )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <p className="rounded-sm bg-surface-2 px-3 py-2 text-xs leading-6 text-fg-secondary">
        {fa.lecture.recorder.honestHint}
      </p>
    </Card>
  );
}
