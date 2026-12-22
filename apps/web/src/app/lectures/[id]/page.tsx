"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Trash2, Upload } from "lucide-react";
import { Card, Progress, Tabs, type TabItem } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { NotesTab } from "@/components/notes/notes-tab";

interface Lecture {
  id: string;
  title: string;
  status: string;
  durationMs: number | null;
}

interface Segment {
  id: string;
  segmentIndex: number;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  edited: boolean;
  uncertain: boolean;
}

interface Transcript {
  id: string;
  version: string;
  segments: Segment[];
}

const STEPS = [
  "uploaded",
  "preparing",
  "transcribing",
  "correcting",
  "ready",
] as const;

function statusLabel(status: string): string {
  const labels: Record<string, string> = fa.lecture.steps;
  if (status === "failed") return fa.lecture.statusFailed;
  return labels[status] ?? status;
}

function TranscriptPanel({
  transcript,
  version,
  onVersionChange,
}: {
  transcript: Transcript;
  version: "raw" | "corrected";
  onVersionChange: (version: "raw" | "corrected") => void;
}): React.JSX.Element {
  return (
    <Card className="print-hide">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-fg">
          {fa.transcript.title}
        </h2>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              onVersionChange("raw");
            }}
            className={`rounded-sm px-3 py-1.5 text-xs ${version === "raw" ? "bg-surface-2 text-fg" : "text-fg-muted"}`}
          >
            {fa.transcript.raw}
          </button>
          <button
            type="button"
            onClick={() => {
              onVersionChange("corrected");
            }}
            className={`rounded-sm px-3 py-1.5 text-xs ${version === "corrected" ? "bg-surface-2 text-fg" : "text-fg-muted"}`}
          >
            {fa.transcript.corrected}
          </button>
        </div>
      </div>
      <div className="font-reading space-y-3">
        {transcript.segments.map((seg) => (
          <p
            key={seg.id}
            className={`leading-8 ${seg.uncertain ? "rounded-sm bg-warning-soft px-2" : ""} ${seg.edited ? "border-s-2 border-accent-fill ps-3" : ""}`}
          >
            <span className="text-xs text-fg-muted tabular-nums">
              {new Intl.NumberFormat("fa-IR").format(
                Math.round(seg.startMs / 1000),
              )}
              s
            </span>{" "}
            {seg.text}
          </p>
        ))}
      </div>
    </Card>
  );
}

export default function LectureDetailPage(): React.JSX.Element {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [version, setVersion] = useState<"raw" | "corrected">("corrected");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const loadLecture = useCallback(async (): Promise<void> => {
    const res = await fetch(`/api/v1/lectures/${id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { lecture: Lecture };
      setLecture(data.lecture);
    }
  }, [id]);

  const loadTranscript = useCallback(async (): Promise<void> => {
    const tRes = await fetch(
      `/api/v1/lectures/${id}/transcript?version=${version}`,
      { cache: "no-store" },
    );
    if (tRes.ok) {
      const data = (await tRes.json()) as { transcript: Transcript | null };
      setTranscript(data.transcript);
    }
  }, [id, version]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void loadLecture();
      void loadTranscript();
    }, 0);
    return () => {
      clearTimeout(handle);
    };
  }, [loadLecture, loadTranscript]);

  const lectureStatus = lecture?.status;
  useEffect(() => {
    if (
      !lectureStatus ||
      lectureStatus === "ready" ||
      lectureStatus === "failed"
    ) {
      return;
    }
    const interval = setInterval(() => {
      void loadLecture();
      void loadTranscript();
    }, 3000);
    return () => {
      clearInterval(interval);
    };
  }, [lectureStatus, loadLecture, loadTranscript]);

  async function onUpload(file: File): Promise<void> {
    setUploading(true);
    setError(null);
    setProgress(0);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/v1/lectures/${id}/audio`);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          setProgress(Math.round((e.loaded / e.total) * 100));
      };
      await new Promise<void>((resolve, reject) => {
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(xhr.responseText));
        };
        xhr.onerror = () => {
          reject(new Error("network"));
        };
        xhr.send(formData);
      });
      await loadLecture();
      await loadTranscript();
    } catch (e) {
      setError(e instanceof Error ? e.message : fa.errors.internal);
    } finally {
      setUploading(false);
    }
  }

  async function deleteLecture(): Promise<void> {
    if (!confirm("این جلسه و همهٔ داده‌هایش برای همیشه حذف می‌شوند. مطمئنی؟"))
      return;
    await fetch(`/api/v1/lectures/${id}`, { method: "DELETE" });
    router.push("/dashboard");
  }

  if (!lecture) {
    return <div className="p-6 text-fg-secondary">{fa.common.loading}</div>;
  }

  const currentStepIndex = STEPS.indexOf(
    lecture.status as (typeof STEPS)[number],
  );

  const tabItems: TabItem[] = [
    {
      value: "notes",
      label: fa.notes.tabs.notes,
      forceMount: true,
      content: <NotesTab lectureId={id} />,
    },
  ];
  if (transcript && transcript.segments.length > 0) {
    tabItems.push({
      value: "transcript",
      label: fa.notes.tabs.transcript,
      forceMount: true,
      content: (
        <TranscriptPanel
          transcript={transcript}
          version={version}
          onVersionChange={setVersion}
        />
      ),
    });
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 md:px-6">
      <header className="flex items-start justify-between gap-4 print-hide">
        <div>
          <h1 className="font-display text-xl font-semibold text-fg">
            {lecture.title}
          </h1>
          <p className="text-sm text-fg-secondary">
            {fa.lecture.status}: {statusLabel(lecture.status)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void deleteLecture();
          }}
          aria-label={fa.lecture.delete}
          className="flex size-11 items-center justify-center rounded-md text-fg-muted hover:bg-danger-soft hover:text-danger print-hide"
        >
          <Trash2 size={20} strokeWidth={1.5} aria-hidden />
        </button>
      </header>

      {lecture.status === "uploaded" && !transcript && (
        <Card className="print-hide">
          <label className="flex cursor-pointer flex-col items-center gap-3 py-8">
            <Upload
              size={32}
              strokeWidth={1.5}
              aria-hidden
              className="text-fg-muted"
            />
            <span className="text-sm text-fg-secondary">
              {fa.lecture.uploadAudio}
            </span>
            <input
              type="file"
              accept="audio/*,video/mp4"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onUpload(file);
              }}
            />
          </label>
          {uploading && (
            <Progress value={progress} label={String(progress) + "%"} />
          )}
          {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        </Card>
      )}

      {lecture.status !== "uploaded" && (
        <Card className="print-hide">
          <ol className="space-y-3">
            {STEPS.map((step, index) => {
              const done =
                index < currentStepIndex || lecture.status === "ready";
              const active =
                index === currentStepIndex && lecture.status !== "ready";
              return (
                <li key={step} className="flex items-center gap-3">
                  <span
                    className={`flex size-8 items-center justify-center rounded-full text-xs font-medium ${
                      done
                        ? "bg-success-soft text-success"
                        : active
                          ? "bg-accent-soft text-accent"
                          : "bg-surface-2 text-fg-muted"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span
                    className={`text-sm ${active ? "font-medium text-fg" : "text-fg-secondary"}`}
                  >
                    {fa.lecture.steps[step]}
                  </span>
                  {active && <Progress label={fa.common.loading} />}
                </li>
              );
            })}
          </ol>
          {lecture.status === "failed" && (
            <p className="mt-4 text-sm text-danger">{fa.lecture.failed}</p>
          )}
        </Card>
      )}

      {lecture.status !== "uploaded" && (
        <Tabs
          items={tabItems}
          defaultValue="notes"
          listClassName="print-hide"
        />
      )}
    </div>
  );
}
