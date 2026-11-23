import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fa } from "../../i18n/fa.ts";
import { testDb, applyTestDatabaseUrl } from "../../test/db.ts";
import { getRedis } from "./rate-limit.ts";
import { SESSION_COOKIE } from "./session.ts";
import { POST as signupPost } from "../../app/api/v1/auth/signup/route.ts";
import { POST as loginPost } from "../../app/api/v1/auth/login/route.ts";
import { POST as logoutPost } from "../../app/api/v1/auth/logout/route.ts";
import { POST as logoutAllPost } from "../../app/api/v1/auth/logout-all/route.ts";
import { POST as resetRequestPost } from "../../app/api/v1/auth/password-reset/request/route.ts";
import { POST as resetConfirmPost } from "../../app/api/v1/auth/password-reset/confirm/route.ts";
import { GET as meGet } from "../../app/api/v1/auth/me/route.ts";

applyTestDatabaseUrl();
const db = testDb();

const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";

function redisTestUrl(): string {
  const url = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
  url.pathname = "/1";
  return url.toString();
}
process.env.REDIS_URL = redisTestUrl();

function post(
  path: string,
  body: unknown,
  cookie?: string,
  origin: string | null = ORIGIN,
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (origin !== null) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function get(path: string, cookie?: string): Request {
  return new Request(`${ORIGIN}${path}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
}

function cookieFrom(response: Response): string | null {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie || !setCookie.startsWith(`${SESSION_COOKIE}=`)) return null;
  const value = setCookie.split(";")[0];
  return value && value.length > SESSION_COOKIE.length + 1 ? value : null;
}

async function bodyOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

async function signupUser(email: string): Promise<string> {
  const response = await signupPost(
    post("/api/v1/auth/signup", { email, password: PASSWORD }),
  );
  const cookie = cookieFrom(response);
  if (!cookie) throw new Error("signup did not issue a session cookie");
  return cookie;
}

function captureResetToken(): { token: () => string } {
  const spy = vi.spyOn(console, "info").mockImplementation(() => undefined);
  return {
    token: () => {
      const line = spy.mock.calls
        .map((c) => String(c[0]))
        .find((l) => l.includes("password reset"));
      spy.mockRestore();
      const match = /token=([A-Za-z0-9_-]+)/.exec(line ?? "");
      if (!match?.[1]) throw new Error("reset email was not logged");
      return match[1];
    },
  };
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE app.users CASCADE`);
  await getRedis().flushdb();
});

describe("signup", () => {
  it("creates an account and a session", async () => {
    const response = await signupPost(
      post("/api/v1/auth/signup", {
        email: "Alice@Example.test",
        password: PASSWORD,
      }),
    );
    expect(response.status).toBe(200);
    const cookie = cookieFrom(response);
    expect(cookie).not.toBeNull();

    const me = await meGet(get("/api/v1/auth/me", cookie ?? undefined));
    expect(me.status).toBe(200);
    // Email is normalized at the boundary.
    expect(((await bodyOf(me)).user as { email: string }).email).toBe(
      "alice@example.test",
    );
  });

  it("rejects weak passwords with a helpful Persian hint", async () => {
    const response = await signupPost(
      post("/api/v1/auth/signup", {
        email: "a@example.test",
        password: "password123",
      }),
    );
    expect(response.status).toBe(400);
    const body = await bodyOf(response);
    expect(
      (body.error as { detail: Record<string, string> }).detail.password,
    ).toBe(fa.auth.passwordTooCommon);
  });

  it("does not reveal that an email is already registered", async () => {
    const first = await signupPost(
      post("/api/v1/auth/signup", {
        email: "a@example.test",
        password: PASSWORD,
      }),
    );
    const second = await signupPost(
      post("/api/v1/auth/signup", {
        email: "a@example.test",
        password: PASSWORD,
      }),
    );
    expect(second.status).toBe(first.status);
    expect((await bodyOf(second)).message).toBe((await bodyOf(first)).message);
    expect(cookieFrom(second)).toBeNull();
  });
});

describe("login", () => {
  it("rotates the session: the pre-login token stops working (fixation defense)", async () => {
    const oldCookie = await signupUser("a@example.test");
    const response = await loginPost(
      post(
        "/api/v1/auth/login",
        { email: "a@example.test", password: PASSWORD },
        oldCookie,
      ),
    );
    expect(response.status).toBe(200);
    const newCookie = cookieFrom(response);
    expect(newCookie).not.toBeNull();
    expect(newCookie).not.toBe(oldCookie);

    expect((await meGet(get("/api/v1/auth/me", oldCookie))).status).toBe(401);
    expect(
      (await meGet(get("/api/v1/auth/me", newCookie ?? undefined))).status,
    ).toBe(200);
  });

  it("returns identical errors for wrong password and unknown email (no enumeration)", async () => {
    await signupUser("a@example.test");
    const wrongPassword = await loginPost(
      post("/api/v1/auth/login", {
        email: "a@example.test",
        password: "wrong password 123",
      }),
    );
    const unknownEmail = await loginPost(
      post("/api/v1/auth/login", {
        email: "nobody@example.test",
        password: "wrong password 123",
      }),
    );
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    const a = await bodyOf(wrongPassword);
    const b = await bodyOf(unknownEmail);
    expect((a.error as { code: string }).code).toBe(
      (b.error as { code: string }).code,
    );
    expect((a.error as { message: string }).message).toBe(
      (b.error as { message: string }).message,
    );
    expect((a.error as { message: string }).message).toBe(
      fa.auth.invalidCredentials,
    );
  });

  it("locks out after repeated failures, even with the correct password", async () => {
    await signupUser("a@example.test");
    for (let i = 0; i < 10; i += 1) {
      await loginPost(
        post("/api/v1/auth/login", {
          email: "a@example.test",
          password: "wrong password 123",
        }),
      );
    }
    const locked = await loginPost(
      post("/api/v1/auth/login", {
        email: "a@example.test",
        password: PASSWORD,
      }),
    );
    expect(locked.status).toBe(429);
    expect(((await bodyOf(locked)).error as { code: string }).code).toBe(
      "LOCKED_OUT",
    );
  });

  it("rate limits a burst of successful logins per IP", async () => {
    await signupUser("a@example.test");
    let last: Response | null = null;
    for (let i = 0; i < 21; i += 1) {
      last = await loginPost(
        post("/api/v1/auth/login", {
          email: "a@example.test",
          password: PASSWORD,
        }),
      );
    }
    expect(last?.status).toBe(429);
    expect(
      ((await bodyOf(last as Response)).error as { code: string }).code,
    ).toBe("RATE_LIMITED");
  });
});

describe("CSRF", () => {
  it("rejects mutations with a foreign origin", async () => {
    const response = await loginPost(
      post(
        "/api/v1/auth/login",
        { email: "a@example.test", password: PASSWORD },
        undefined,
        "https://evil.example",
      ),
    );
    expect(response.status).toBe(403);
    expect(((await bodyOf(response)).error as { code: string }).code).toBe(
      "FORBIDDEN_ORIGIN",
    );
  });

  it("rejects mutations with no origin at all", async () => {
    const response = await loginPost(
      post(
        "/api/v1/auth/login",
        { email: "a@example.test", password: PASSWORD },
        undefined,
        null,
      ),
    );
    expect(response.status).toBe(403);
  });
});

describe("logout", () => {
  it("invalidates the current session and clears the cookie", async () => {
    const cookie = await signupUser("a@example.test");
    const response = await logoutPost(post("/api/v1/auth/logout", {}, cookie));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await meGet(get("/api/v1/auth/me", cookie))).status).toBe(401);
  });

  it("logout-all invalidates every device", async () => {
    const deviceA = await signupUser("a@example.test");
    const deviceB = cookieFrom(
      await loginPost(
        post("/api/v1/auth/login", {
          email: "a@example.test",
          password: PASSWORD,
        }),
      ),
    );
    const response = await logoutAllPost(
      post("/api/v1/auth/logout-all", {}, deviceA),
    );
    expect(response.status).toBe(200);
    expect((await meGet(get("/api/v1/auth/me", deviceA))).status).toBe(401);
    expect(
      (await meGet(get("/api/v1/auth/me", deviceB ?? undefined))).status,
    ).toBe(401);
  });

  it("requires a session for logout-all", async () => {
    const response = await logoutAllPost(post("/api/v1/auth/logout-all", {}));
    expect(response.status).toBe(401);
  });
});

describe("password reset", () => {
  it("works end to end and invalidates old sessions", async () => {
    const oldCookie = await signupUser("a@example.test");
    const capture = captureResetToken();
    const requested = await resetRequestPost(
      post("/api/v1/auth/password-reset/request", { email: "a@example.test" }),
    );
    expect(requested.status).toBe(200);
    const token = capture.token();

    const confirmed = await resetConfirmPost(
      post("/api/v1/auth/password-reset/confirm", {
        token,
        password: "a brand new password 42",
      }),
    );
    expect(confirmed.status).toBe(200);
    expect(cookieFrom(confirmed)).not.toBeNull();
    expect((await meGet(get("/api/v1/auth/me", oldCookie))).status).toBe(401);

    const loginOld = await loginPost(
      post("/api/v1/auth/login", {
        email: "a@example.test",
        password: PASSWORD,
      }),
    );
    expect(loginOld.status).toBe(401);
  });

  it("rejects token reuse", async () => {
    await signupUser("a@example.test");
    const capture = captureResetToken();
    await resetRequestPost(
      post("/api/v1/auth/password-reset/request", { email: "a@example.test" }),
    );
    const token = capture.token();
    const first = await resetConfirmPost(
      post("/api/v1/auth/password-reset/confirm", {
        token,
        password: "a brand new password 42",
      }),
    );
    expect(first.status).toBe(200);
    const second = await resetConfirmPost(
      post("/api/v1/auth/password-reset/confirm", {
        token,
        password: "another password 42",
      }),
    );
    expect(second.status).toBe(400);
    expect(((await bodyOf(second)).error as { code: string }).code).toBe(
      "RESET_TOKEN_INVALID",
    );
  });

  it("rejects expired tokens", async () => {
    await signupUser("a@example.test");
    const capture = captureResetToken();
    await resetRequestPost(
      post("/api/v1/auth/password-reset/request", { email: "a@example.test" }),
    );
    const token = capture.token();
    await db.execute(
      sql`UPDATE app.password_reset_tokens SET expires_at = now() - interval '1 minute'`,
    );
    const response = await resetConfirmPost(
      post("/api/v1/auth/password-reset/confirm", {
        token,
        password: "a brand new password 42",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("responds identically for unknown emails (no enumeration)", async () => {
    await signupUser("a@example.test");
    const known = await resetRequestPost(
      post("/api/v1/auth/password-reset/request", { email: "a@example.test" }),
    );
    const unknown = await resetRequestPost(
      post("/api/v1/auth/password-reset/request", {
        email: "nobody@example.test",
      }),
    );
    expect(known.status).toBe(unknown.status);
    expect((await bodyOf(known)).message).toBe((await bodyOf(unknown)).message);
  });
});

describe("session expiry", () => {
  it("rejects idle-expired sessions", async () => {
    const cookie = await signupUser("a@example.test");
    await db.execute(
      sql`UPDATE app.sessions SET last_seen_at = now() - interval '8 days'`,
    );
    expect((await meGet(get("/api/v1/auth/me", cookie))).status).toBe(401);
  });

  it("rejects absolute-expired sessions", async () => {
    const cookie = await signupUser("a@example.test");
    await db.execute(
      sql`UPDATE app.sessions SET expires_at = now() - interval '1 minute'`,
    );
    expect((await meGet(get("/api/v1/auth/me", cookie))).status).toBe(401);
  });
});
