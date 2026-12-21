import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { cn, focusRing } from "./utils";

const fieldBase =
  "w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-fg placeholder:text-fg-muted transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] disabled:opacity-50 aria-invalid:border-danger";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({
  invalid,
  className,
  ...rest
}: InputProps): React.JSX.Element {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(fieldBase, "h-11", focusRing, className)}
      {...rest}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export function Textarea({
  invalid,
  className,
  ...rest
}: TextareaProps): React.JSX.Element {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cn(fieldBase, "min-h-24 py-2 leading-8", focusRing, className)}
      {...rest}
    />
  );
}

export interface FieldProps {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: (ids: { id: string; describedBy: string | undefined }) => ReactNode;
}

/** Label + hint + error with correct aria wiring, so forms can't forget it. */
export function Field({
  label,
  hint,
  error,
  children,
}: FieldProps): React.JSX.Element {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
      </label>
      {children({ id, describedBy })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-fg-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
