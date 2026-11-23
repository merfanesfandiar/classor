"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { fa } from "@/i18n/fa";
import {
  applyTheme,
  readStoredTheme,
  storeTheme,
  THEME_CHANGE_EVENT,
  type ThemeChoice,
} from "@/lib/theme";

const ORDER: ThemeChoice[] = ["system", "light", "dark"];
const LABELS: Record<ThemeChoice, string> = {
  system: fa.theme.system,
  light: fa.theme.light,
  dark: fa.theme.dark,
};
const ICONS: Record<ThemeChoice, typeof Sun> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = (): void => {
    if (readStoredTheme() === "system") applyTheme("system");
    onChange();
  };
  window.addEventListener("storage", onChange);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  media.addEventListener("change", onSystemChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    media.removeEventListener("change", onSystemChange);
  };
}

export function ThemeSwitcher(): React.JSX.Element {
  // Server snapshot is "system"; the client resyncs right after hydration.
  const choice = useSyncExternalStore(
    subscribe,
    readStoredTheme,
    () => "system" as const,
  );
  const Icon = ICONS[choice];

  function cycle(): void {
    const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length] ?? "system";
    storeTheme(next);
    applyTheme(next);
  }

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`${fa.theme.label}: ${LABELS[choice]}`}
      title={LABELS[choice]}
      className="flex size-11 items-center justify-center rounded-md text-fg-secondary transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <Icon size={20} strokeWidth={1.5} aria-hidden />
    </button>
  );
}
