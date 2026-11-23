import * as ProgressPrimitive from "@radix-ui/react-progress";
import type { HTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TriangleAlert } from "lucide-react";
import { cn } from "./utils";

type BadgeVariant =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger";

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  neutral: "bg-surface-2 text-fg-secondary",
  accent: "bg-accent-soft text-accent",
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export function Badge({
  variant = "neutral",
  children,
}: {
  variant?: BadgeVariant;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        BADGE_VARIANTS[variant],
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md" | "lg";
}): React.JSX.Element {
  const sizes = {
    sm: "size-8 text-xs",
    md: "size-10 text-sm",
    lg: "size-12 text-base",
  };
  const initial = name.trim().charAt(0) || "؟";
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-medium text-accent",
        sizes[size],
      )}
    >
      {initial}
    </span>
  );
}

export function Card({
  className,
  ...rest
}: HTMLAttributes<HTMLElement>): React.JSX.Element {
  return (
    <section
      className={cn(
        "rounded-md border border-border bg-surface p-6",
        className,
      )}
      {...rest}
    />
  );
}

export function Skeleton({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-pulse rounded-sm bg-surface-2 motion-reduce:animate-none",
        className,
      )}
    />
  );
}

export function Progress({
  value,
  label,
}: {
  value?: number;
  label: string;
}): React.JSX.Element {
  const indeterminate = value === undefined;
  return (
    <ProgressPrimitive.Root
      value={indeterminate ? null : value}
      aria-label={label}
      className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <ProgressPrimitive.Indicator
        className={cn(
          "h-full rounded-full bg-accent-fill",
          indeterminate
            ? "w-1/3 animate-indeterminate motion-reduce:animate-none"
            : "transition-transform duration-[var(--duration-base)] ease-[var(--ease-standard)]",
        )}
        style={
          indeterminate
            ? undefined
            : { transform: `translateX(${String(100 - value)}%)` }
        }
      />
    </ProgressPrimitive.Root>
  );
}

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-3 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-fg-muted">
        <Icon size={24} strokeWidth={1.5} aria-hidden />
      </span>
      <h3 className="font-display text-lg font-semibold text-fg">{title}</h3>
      <p className="text-sm text-fg-secondary">{body}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title: string;
  body: string;
  action?: ReactNode;
  requestId?: string;
}

export function ErrorState({
  title,
  body,
  action,
  requestId,
}: ErrorStateProps): React.JSX.Element {
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-sm flex-col items-center gap-3 py-12 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger">
        <TriangleAlert size={24} strokeWidth={1.5} aria-hidden />
      </span>
      <h3 className="font-display text-lg font-semibold text-fg">{title}</h3>
      <p className="text-sm text-fg-secondary">{body}</p>
      {action && <div className="mt-2">{action}</div>}
      {requestId && (
        <p className="text-xs text-fg-muted" dir="ltr">
          {requestId}
        </p>
      )}
    </div>
  );
}
