import { AppError } from "../api/errors.ts";

/**
 * CSRF defense layer 1 (layer 2 is the SameSite=Lax session cookie):
 * every state-changing request must carry an Origin (or Referer) matching
 * our own origin. Browsers always send Origin on cross-origin POSTs, and
 * attacker pages cannot forge it.
 */
export function assertTrustedOrigin(request: Request): void {
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const expected = new URL(appUrl).origin;
  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (origin !== expected) throw new AppError("FORBIDDEN_ORIGIN");
    return;
  }
  const referer = request.headers.get("referer");
  if (referer !== null) {
    try {
      if (new URL(referer).origin === expected) return;
    } catch {
      throw new AppError("FORBIDDEN_ORIGIN");
    }
  }
  throw new AppError("FORBIDDEN_ORIGIN");
}
