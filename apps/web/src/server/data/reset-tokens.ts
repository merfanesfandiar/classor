import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { passwordResetTokens, type PasswordResetToken } from "../db/schema.ts";

/** Pre-auth lookup by token hash; mutations are owner-scoped or single-use guarded. */

export async function createResetToken(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<PasswordResetToken> {
  const [token] = await getDb()
    .insert(passwordResetTokens)
    .values({ userId, tokenHash, expiresAt })
    .returning();
  if (!token) throw new Error("insert returned no row");
  return token;
}

export async function findResetTokenByHash(
  tokenHash: string,
): Promise<PasswordResetToken | null> {
  const [token] = await getDb()
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .limit(1);
  return token ?? null;
}

/** Single-use guard: only an unused token can be marked used; returns false on reuse. */
export async function markResetTokenUsed(
  userId: string,
  tokenId: string,
): Promise<boolean> {
  const updated = await getDb()
    .update(passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(passwordResetTokens.userId, userId),
        eq(passwordResetTokens.id, tokenId),
        isNull(passwordResetTokens.usedAt),
      ),
    )
    .returning({ id: passwordResetTokens.id });
  return updated.length > 0;
}

export async function deleteResetTokensForUser(userId: string): Promise<void> {
  await getDb()
    .delete(passwordResetTokens)
    .where(eq(passwordResetTokens.userId, userId));
}
