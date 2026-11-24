import { generateOpaqueToken, hashToken } from "./tokens.ts";
import { createSession, findSessionByTokenHash } from "../data/sessions.ts";
import { forUser } from "../data/scope.ts";
import { findUserById } from "../data/users.ts";
import type { Session, User } from "../db/schema.ts";

export const SESSION_COOKIE = "classor_session";
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_THROTTLE_MS = 60 * 1000;

export interface AuthenticatedContext {
  user: User;
  session: Session;
}

export async function startSession(
  userId: string,
): Promise<{ token: string; session: Session }> {
  const token = generateOpaqueToken();
  const session = await createSession(
    userId,
    hashToken(token),
    new Date(Date.now() + SESSION_ABSOLUTE_MS),
  );
  return { token, session };
}

export function sessionCookie(token: string): string {
  const maxAge = Math.floor(SESSION_ABSOLUTE_MS / 1000);
  // Secure is safe on localhost (browsers treat it as trustworthy) and required in prod.
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${String(maxAge)}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export function readSessionToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

/** Validates absolute + idle expiry; throttled sliding touch keeps writes cheap. */
export async function authenticateRequest(
  request: Request,
): Promise<AuthenticatedContext | null> {
  const token = readSessionToken(request);
  if (!token) return null;
  return authenticateToken(token);
}

export async function authenticateToken(
  token: string,
): Promise<AuthenticatedContext | null> {
  const session = await findSessionByTokenHash(hashToken(token));
  if (!session) return null;

  const now = Date.now();
  if (session.expiresAt.getTime() <= now) return null;
  if (session.lastSeenAt.getTime() + SESSION_IDLE_MS <= now) return null;

  const user = await findUserById(session.userId);
  if (!user) return null;

  if (now - session.lastSeenAt.getTime() > TOUCH_THROTTLE_MS) {
    await forUser(user.id).sessions.touch(session.id);
  }
  return { user, session };
}

/** Rotation: any session presented at login is destroyed before the new one starts. */
export async function rotateSessionOnLogin(
  request: Request,
  userId: string,
): Promise<{ token: string; session: Session }> {
  const oldToken = readSessionToken(request);
  if (oldToken) {
    const oldSession = await findSessionByTokenHash(hashToken(oldToken));
    if (oldSession) {
      await forUser(oldSession.userId).sessions.delete(oldSession.id);
    }
  }
  return startSession(userId);
}
