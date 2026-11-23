import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./utils";
import { IconButton } from "./button";

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  closeLabel: string;
}

export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  closeLabel,
}: DialogProps): React.JSX.Element {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && (
        <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 animate-overlay-in data-[state=closed]:animate-overlay-out motion-reduce:animate-none dark:bg-black/60" />
        <DialogPrimitive.Content
          dir="rtl"
          className="fixed inset-0 z-50 m-auto h-fit max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border border-border bg-surface p-6 shadow-3 animate-content-in data-[state=closed]:animate-content-out motion-reduce:animate-none"
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <DialogPrimitive.Title className="font-display text-lg font-semibold text-fg">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="text-sm text-fg-secondary">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label={closeLabel} className="-me-2 -mt-1 size-9">
                <X size={20} strokeWidth={1.5} aria-hidden />
              </IconButton>
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface SheetProps extends Omit<DialogProps, "description"> {
  side?: "bottom" | "inline-end";
  description?: string;
}

/** Mobile-first sheet: bottom on phones, inline-end (left in RTL) on larger screens. */
export function Sheet({
  side = "bottom",
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  closeLabel,
}: SheetProps): React.JSX.Element {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && (
        <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 animate-overlay-in data-[state=closed]:animate-overlay-out motion-reduce:animate-none dark:bg-black/60" />
        <DialogPrimitive.Content
          dir="rtl"
          className={cn(
            "fixed z-50 overflow-y-auto border-border bg-surface p-6 shadow-3 animate-sheet-in motion-reduce:animate-none",
            side === "bottom" &&
              "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-xl border-t",
            side === "inline-end" && "inset-y-0 end-0 w-full max-w-sm border-s",
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <DialogPrimitive.Title className="font-display text-lg font-semibold text-fg">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="text-sm text-fg-secondary">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label={closeLabel} className="-me-2 -mt-1 size-9">
                <X size={20} strokeWidth={1.5} aria-hidden />
              </IconButton>
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
