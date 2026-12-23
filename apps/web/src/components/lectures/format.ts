const faNumber = new Intl.NumberFormat("fa-IR");
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function toPersianDigits(value: string): string {
  return value.replace(
    /\d/g,
    (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit,
  );
}

export function formatNumber(value: number): string {
  return faNumber.format(value);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "۰ مگابایت";
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 1024) {
    return `${faNumber.format(Math.round((megabytes / 1024) * 10) / 10)} گیگابایت`;
  }
  if (megabytes < 1) {
    return `${faNumber.format(Math.max(1, Math.round(megabytes * 1024)))} کیلوبایت`;
  }
  return `${faNumber.format(Math.round(megabytes * 10) / 10)} مگابایت`;
}

/** Clock label for audio positions: m:ss or h:mm:ss with Persian digits. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const secondsLabel = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${toPersianDigits(String(hours))}:${toPersianDigits(String(minutes).padStart(2, "0"))}:${toPersianDigits(secondsLabel)}`;
  }
  return `${toPersianDigits(String(minutes))}:${toPersianDigits(secondsLabel)}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
