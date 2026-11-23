import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { Check } from "lucide-react";
import { cn, focusRing } from "./utils";

export interface CheckboxProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
}

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  id,
  disabled,
}: CheckboxProps): React.JSX.Element {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-fg">
      <CheckboxPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] data-[state=checked]:border-accent-fill data-[state=checked]:bg-accent-fill disabled:opacity-50",
          focusRing,
        )}
      >
        <CheckboxPrimitive.Indicator>
          <Check
            size={14}
            strokeWidth={2}
            aria-hidden
            className="text-on-accent"
          />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      {label}
    </label>
  );
}

export interface SwitchProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  id,
  disabled,
}: SwitchProps): React.JSX.Element {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-base text-fg">
      {label}
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full border border-border-strong bg-surface-2 transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] data-[state=checked]:border-accent-fill data-[state=checked]:bg-accent-fill disabled:opacity-50",
          focusRing,
        )}
      >
        {/* RTL: the "on" position is to the left, so the thumb travels negative-X. */}
        <SwitchPrimitive.Thumb className="absolute top-0.5 start-0.5 block size-4.5 rounded-full bg-surface shadow-1 transition-transform duration-[var(--duration-fast)] ease-[var(--ease-standard)] data-[state=checked]:-translate-x-5" />
      </SwitchPrimitive.Root>
    </label>
  );
}
