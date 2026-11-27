"use client";

import { useEffect, useSyncExternalStore, useState } from "react";
import { Download, Share } from "lucide-react";
import { Button, Card } from "@classor/ui";
import { fa } from "@/i18n/fa";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallGuide(): React.JSX.Element | null {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    null,
  );

  const isStandalone = useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia("(display-mode: standalone)");
      media.addEventListener("change", onChange);
      return () => {
        media.removeEventListener("change", onChange);
      };
    },
    () => window.matchMedia("(display-mode: standalone)").matches,
    () => false,
  );

  const isIOS = useSyncExternalStore(
    () => {
      return () => undefined;
    },
    () =>
      /iPad|iPhone|iPod/.test(window.navigator.userAgent) &&
      !("MSStream" in window),
    () => false,
  );

  useEffect(() => {
    const handler = (event: Event): void => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  if (isStandalone) return null;

  if (deferred) {
    return (
      <Card className="mt-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-fg">{fa.install.title}</p>
            <p className="text-xs text-fg-secondary">{fa.install.android}</p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              void deferred.prompt();
              setDeferred(null);
            }}
          >
            <Download size={16} strokeWidth={1.5} aria-hidden />
            {fa.install.android}
          </Button>
        </div>
      </Card>
    );
  }

  if (isIOS) {
    return (
      <Card className="mt-6">
        <div className="flex items-start gap-3">
          <Share
            size={20}
            strokeWidth={1.5}
            aria-hidden
            className="mt-0.5 shrink-0 text-fg-secondary"
          />
          <div>
            <p className="text-sm font-medium text-fg">{fa.install.iosTitle}</p>
            <p className="text-xs text-fg-secondary">{fa.install.iosBody}</p>
          </div>
        </div>
      </Card>
    );
  }

  return null;
}
