import { fa } from "@/i18n/fa";
import { isActiveStatus } from "./types";

export type StatusVariant =
  | "success"
  | "danger"
  | "warning"
  | "info"
  | "neutral";

export function lectureStatusLabel(status: string): string {
  if (status === "failed") return fa.lecture.statusFailed;
  if (status === "cancelled") return fa.lecture.statusCancelled;
  if (status === "ready") return fa.lecture.statusReady;
  const steps: Record<string, string> = fa.lecture.steps;
  return steps[status] ?? status;
}

export function lectureStatusVariant(status: string): StatusVariant {
  if (status === "ready") return "success";
  if (status === "failed") return "danger";
  if (status === "cancelled") return "warning";
  if (isActiveStatus(status)) return "info";
  return "neutral";
}
