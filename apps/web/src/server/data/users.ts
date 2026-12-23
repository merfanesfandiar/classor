import { eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { users, type User } from "../db/schema.ts";

/** Identity lookups only. Post-auth access to user-owned rows goes through scope.ts. */

export async function createUser(
  email: string,
  passwordHash: string,
): Promise<User> {
  const [user] = await getDb()
    .insert(users)
    .values({ email, passwordHash })
    .returning();
  if (!user) throw new Error("insert returned no row");
  return user;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const [user] = await getDb()
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return user ?? null;
}

export async function findUserById(id: string): Promise<User | null> {
  const [user] = await getDb()
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return user ?? null;
}

export async function updateUserPassword(
  id: string,
  passwordHash: string,
): Promise<void> {
  await getDb().update(users).set({ passwordHash }).where(eq(users.id, id));
}

/** Record durable consent for sending lecture text to the generation service. */
export async function recordNotesConsent(
  userId: string,
  at: Date,
): Promise<void> {
  await getDb()
    .update(users)
    .set({ notesConsentAt: at })
    .where(eq(users.id, userId));
}
