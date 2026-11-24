"use client";

import { CloudOff, RefreshCw } from "lucide-react";
import { Button } from "@classor/ui";
import { fa } from "@/i18n/fa";

export default function OfflinePage(): React.JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-surface-2 text-fg-muted">
        <CloudOff size={32} strokeWidth={1.5} aria-hidden />
      </span>
      <div className="space-y-2">
        <h1 className="font-display text-xl font-semibold text-fg">
          {fa.offline.title}
        </h1>
        <p className="max-w-sm text-sm text-fg-secondary">{fa.offline.body}</p>
      </div>
      <Button
        onClick={() => {
          window.location.reload();
        }}
      >
        <RefreshCw size={16} strokeWidth={1.5} aria-hidden />
        {fa.offline.action}
      </Button>
    </div>
  );
}
