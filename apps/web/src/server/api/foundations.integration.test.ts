import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware.ts";
import { GET as healthGet } from "../../app/api/v1/health/route.ts";
import { applyTestDatabaseUrl } from "../../test/db.ts";

applyTestDatabaseUrl();

describe("security headers", () => {
  it("sets a nonce CSP, HSTS, and frame protections on every response", () => {
    const response = middleware(new NextRequest("http://localhost:3000/"));
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(
      /script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/,
    );
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(response.headers.get("strict-transport-security")).toContain(
      "max-age=63072000",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("permissions-policy")).toContain(
      "geolocation=()",
    );
  });

  it("gives every request a fresh nonce", () => {
    const a = middleware(new NextRequest("http://localhost:3000/"));
    const b = middleware(new NextRequest("http://localhost:3000/"));
    expect(a.headers.get("content-security-policy")).not.toBe(
      b.headers.get("content-security-policy"),
    );
  });
});

describe("health endpoint", () => {
  it("reports database and redis connectivity", async () => {
    const response = await healthGet(
      new Request("http://localhost:3000/api/v1/health"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, string>;
    expect(body).toEqual({ status: "ok", database: "ok", redis: "ok" });
  });
});
