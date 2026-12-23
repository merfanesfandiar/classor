import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../auth/password.ts";
import { createSession, findSessionByTokenHash } from "./sessions.ts";
import { createResetToken, markResetTokenUsed } from "./reset-tokens.ts";
import { forUser } from "./scope.ts";
import { createUser } from "./users.ts";
import { testDb, applyTestDatabaseUrl } from "../../test/db.ts";
import type { User } from "../db/schema.ts";

applyTestDatabaseUrl();
const db = testDb();

async function makeUser(label: string): Promise<User> {
  return createUser(
    `${label}@example.test`,
    await hashPassword("correct horse battery"),
  );
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE app.users CASCADE`);
});

describe("ownership scope", () => {
  it("lists only the owner's sessions", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    await createSession(alice.id, "hash-a1", new Date(Date.now() + 60_000));
    await createSession(alice.id, "hash-a2", new Date(Date.now() + 60_000));
    await createSession(bob.id, "hash-b1", new Date(Date.now() + 60_000));

    const aliceSessions = await forUser(alice.id).sessions.list();
    expect(aliceSessions).toHaveLength(2);
    expect(aliceSessions.every((s) => s.userId === alice.id)).toBe(true);
  });

  it("cannot delete another user's session by id", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    const bobSession = await createSession(
      bob.id,
      "hash-b1",
      new Date(Date.now() + 60_000),
    );

    const deleted = await forUser(alice.id).sessions.delete(bobSession.id);

    expect(deleted).toBe(false);
    expect(await findSessionByTokenHash("hash-b1")).not.toBeNull();
  });

  it("deleteAll never touches other users' sessions", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    await createSession(alice.id, "hash-a1", new Date(Date.now() + 60_000));
    await createSession(bob.id, "hash-b1", new Date(Date.now() + 60_000));

    const count = await forUser(alice.id).sessions.deleteAll();

    expect(count).toBe(1);
    expect(await findSessionByTokenHash("hash-b1")).not.toBeNull();
  });

  it("cannot consume another user's reset token", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    const aliceToken = await createResetToken(
      alice.id,
      "reset-a",
      new Date(Date.now() + 60_000),
    );

    const used = await markResetTokenUsed(bob.id, aliceToken.id);

    expect(used).toBe(false);
    const untouched = await db.query.passwordResetTokens.findFirst({
      where: (t, { eq }) => eq(t.id, aliceToken.id),
    });
    expect(untouched?.usedAt).toBeNull();
  });
});
