"use client";

import * as ToastPrimitive from "@radix-ui/react-toast";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { cn } from "./utils";

type ToastVariant = "info" | "success" | "warning" | "danger";

interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
}

interface ToastRecord extends ToastInput {
  id: number;
}

const ToastContext = createContext<{
  toast: (input: ToastInput) => void;
} | null>(null);

export function useToast(): { toast: (input: ToastInput) => void } {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}

const ICONS: Record<ToastVariant, typeof Info> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

const ICON_COLORS: Record<ToastVariant, string> = {
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

let nextId = 0;

export function ToastProvider({
  children,
  closeLabel,
}: {
  children: ReactNode;
  closeLabel: string;
}): React.JSX.Element {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const toast = useCallback((input: ToastInput): void => {
    nextId += 1;
    const record: ToastRecord = { ...input, id: nextId };
    setToasts((current) => [...current.slice(-3), record]);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider swipeDirection="right" duration={5000}>
        {children}
        {toasts.map((record) => {
          const Icon = ICONS[record.variant ?? "info"];
          return (
            <ToastPrimitive.Root
              key={record.id}
              className="flex items-start gap-3 rounded-md border border-border bg-surface p-4 shadow-3 animate-toast-in motion-reduce:animate-none"
              onOpenChange={(open) => {
                if (!open) {
                  setToasts((current) =>
                    current.filter((t) => t.id !== record.id),
                  );
                }
              }}
            >
              <Icon
                size={20}
                strokeWidth={1.5}
                aria-hidden
                className={cn(
                  "mt-0.5 shrink-0",
                  ICON_COLORS[record.variant ?? "info"],
                )}
              />
              <div className="min-w-0 flex-1">
                <ToastPrimitive.Title className="text-sm font-medium text-fg">
                  {record.title}
                </ToastPrimitive.Title>
                {record.description && (
                  <ToastPrimitive.Description className="mt-0.5 text-sm text-fg-secondary">
                    {record.description}
                  </ToastPrimitive.Description>
                )}
              </div>
              <ToastPrimitive.Close
                aria-label={closeLabel}
                className="text-xs text-fg-muted underline-offset-2 hover:underline"
              >
                {closeLabel}
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed bottom-20 start-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 outline-none md:bottom-4" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
