const numberFormatter = new Intl.NumberFormat("fa-IR");
const dateTimeFormatter = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Presentation-layer number formatting only; stored data stays Latin. */
export function faNumber(value: number): string {
  return numberFormatter.format(value);
}

export function faPercent(ratio: number): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  return `${numberFormatter.format(Math.round(clamped * 100))}٪`;
}

export function faSeconds(ms: number): string {
  return numberFormatter.format(Math.round(ms / 1000));
}

export function faDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFormatter.format(date);
}
