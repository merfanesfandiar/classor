import { and, eq, lt } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { sessions, type Session } from "../db/schema.ts";

/**
 * Pre-auth lookup by token hash establishes identity; every other operation
 * requires the owner's userId in the predicate. Callers outside the auth
 * service must use forUser() in scope.ts instead of this module.
 */

export async function createSession(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<Session> {
  const [session] = await getDb()
    .insert(sessions)
    .values({ userId, tokenHash, expiresAt })
    .returning();
  if (!session) throw new Error("insert returned no row");
  return session;
}

export async function findSessionByTokenHash(
  tokenHash: string,
): Promise<Session | null> {
  const [session] = await getDb()
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1);
  return session ?? null;
}

export async function listSessionsForUser(userId: string): Promise<Session[]> {
  return getDb().select().from(sessions).where(eq(sessions.userId, userId));
}

export async function deleteSessionForUser(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const deleted = await getDb()
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.id, sessionId)))
    .returning({ id: sessions.id });
  return deleted.length > 0;
}

export async function deleteAllSessionsForUser(
  userId: string,
): Promise<number> {
  const deleted = await getDb()
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ id: sessions.id });
  return deleted.length;
}

export async function touchSession(
  userId: string,
  sessionId: string,
): Promise<void> {
  await getDb()
    .update(sessions)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(sessions.userId, userId), eq(sessions.id, sessionId)));
}

export async function deleteExpiredSessions(now: Date): Promise<number> {
  const deleted = await getDb()
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  return deleted.length;
}
