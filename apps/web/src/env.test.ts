import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const validRaw = {
  DATABASE_URL: "postgresql://classor:classor_dev_only@localhost:5432/classor",
  REDIS_URL: "redis://localhost:6379",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "classor-uploads",
  S3_ACCESS_KEY: "classor_dev_only",
  S3_SECRET_KEY: "classor_dev_only_secret",
  PROCESSING_INTERNAL_URL: "http://localhost:8001",
  PROCESSING_INTERNAL_TOKEN: "dev-only-internal-token-change-me-0123456789",
};

describe("parseEnv", () => {
  it("parses a valid configuration and applies defaults", () => {
    const env = parseEnv(validRaw);
    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.S3_BUCKET).toBe("classor-uploads");
  });

  it("refuses a configuration with a missing required variable", () => {
    const raw: Record<string, string> = { ...validRaw };
    delete raw.DATABASE_URL;
    expect(() => parseEnv(raw)).toThrow(/DATABASE_URL/);
  });

  it("refuses a malformed URL", () => {
    expect(() => parseEnv({ ...validRaw, REDIS_URL: "not-a-url" })).toThrow(
      /REDIS_URL/,
    );
  });

  it("refuses a weak internal service token", () => {
    expect(() =>
      parseEnv({ ...validRaw, PROCESSING_INTERNAL_TOKEN: "short" }),
    ).toThrow(/PROCESSING_INTERNAL_TOKEN/);
  });
});
