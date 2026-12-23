"use client";

import { useState } from "react";
import { Check, CircleAlert, RotateCcw, XCircle } from "lucide-react";
import { Badge, Button, Card, Progress, Spinner } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { ApiClientError, apiPost } from "@/lib/api-client";
import { formatNumber } from "./format";
import type { JobSummary } from "./types";
import { isActiveStatus } from "./types";

const STEPS = [
  "uploaded",
  "preparing",
  "transcribing",
  "correcting",
  "ready",
] as const;

type Step = (typeof STEPS)[number];

interface ProcessingStepperProps {
  lectureId: string;
  lectureStatus: string;
  job: JobSummary | null;
  onChanged: () => Promise<void>;
}

function statusLabel(status: string): string {
  if (status === "failed") return fa.lecture.statusFailed;
  if (status === "cancelled") return fa.lecture.statusCancelled;
  if (status === "ready") return fa.lecture.statusReady;
  if (status in fa.lecture.steps) {
    return fa.lecture.steps[status as Step];
  }
  return status;
}

export function ProcessingStepper({
  lectureId,
  lectureStatus,
  job,
  onChanged,
}: ProcessingStepperProps): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = job?.status ?? lectureStatus;
  const active = isActiveStatus(status);
  const failed = status === "failed";
  const cancelled = status === "cancelled";
  const ready = status === "ready";

  const currentIndex = ready ? STEPS.length - 1 : STEPS.indexOf(status as Step);

  async function cancel(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/v1/lectures/${lectureId}/cancel`, {});
      await onChanged();
    } catch (caught) {
      setError(
        caught instanceof ApiClientError ? caught.message : fa.errors.internal,
      );
    } finally {
      setBusy(false);
    }
  }

  async function retry(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/api/v1/lectures/${lectureId}/retry`, {});
      await onChanged();
    } catch (caught) {
      setError(
        caught instanceof ApiClientError ? caught.message : fa.errors.internal,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4 print-hide">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-fg">
          {fa.lecture.processing.title}
        </h2>
        <Badge
          variant={
            ready
              ? "success"
              : failed
                ? "danger"
                : cancelled
                  ? "warning"
                  : "info"
          }
        >
          {statusLabel(status)}
        </Badge>
      </div>

      {active && (
        <div className="space-y-2">
          <Progress
            value={job?.progressPercent ?? 0}
            label={fa.lecture.processing.progress}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-secondary">
            <span>
              {status === "uploaded"
                ? fa.lecture.processing.queued
                : `${fa.lecture.processing.progress}: ${formatNumber(job?.progressPercent ?? 0)}٪`}
            </span>
            {job && job.attemptCount > 0 && (
              <span>
                {fa.lecture.processing.attempt} {formatNumber(job.attemptCount)}{" "}
                {fa.lecture.processing.of} {formatNumber(job.maxAttempts)}
              </span>
            )}
          </div>
        </div>
      )}

      <ol className="space-y-3">
        {STEPS.map((step, index) => {
          const done = ready || (currentIndex > index && currentIndex >= 0);
          const activeStep = active && index === currentIndex;
          return (
            <li key={step} className="flex items-center gap-3">
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                  done
                    ? "bg-success-soft text-success"
                    : activeStep
                      ? "bg-accent-soft text-accent"
                      : "bg-surface-2 text-fg-muted"
                }`}
              >
                {done ? (
                  <Check size={16} strokeWidth={2} aria-hidden />
                ) : activeStep ? (
                  <Spinner size={14} />
                ) : (
                  formatNumber(index + 1)
                )}
              </span>
              <span
                className={`text-sm ${
                  activeStep
                    ? "font-medium text-fg"
                    : done
                      ? "text-fg-secondary"
                      : "text-fg-muted"
                }`}
              >
                {fa.lecture.steps[step]}
              </span>
            </li>
          );
        })}
      </ol>

      {failed && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger"
        >
          <CircleAlert
            size={18}
            strokeWidth={1.5}
            aria-hidden
            className="mt-0.5 shrink-0"
          />
          <span>{job?.failureReason ?? fa.lecture.failed}</span>
        </div>
      )}

      {cancelled && (
        <div className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          <XCircle
            size={18}
            strokeWidth={1.5}
            aria-hidden
            className="mt-0.5 shrink-0"
          />
          <span>{fa.lecture.processing.cancelled}</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {active && (
          <Button
            variant="secondary"
            onClick={() => {
              void cancel();
            }}
            loading={busy}
          >
            <XCircle size={16} strokeWidth={1.5} aria-hidden />
            {fa.lecture.processing.cancel}
          </Button>
        )}
        {(failed || cancelled) && (
          <Button
            onClick={() => {
              void retry();
            }}
            loading={busy}
          >
            <RotateCcw size={16} strokeWidth={1.5} aria-hidden />
            {fa.lecture.processing.retry}
          </Button>
        )}
      </div>
    </Card>
  );
}
