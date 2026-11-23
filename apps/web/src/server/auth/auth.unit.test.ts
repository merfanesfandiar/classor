import { afterEach, describe, expect, it, vi } from "vitest";
import { fa } from "../../i18n/fa.ts";
import { AppError } from "../api/errors.ts";
import { assertTrustedOrigin } from "./csrf.ts";
import { validatePasswordStrength } from "./validation.ts";
import { getEmailProvider } from "./providers/email.ts";
import { getSmsProvider } from "./providers/sms.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("password policy", () => {
  it("accepts a long ordinary passphrase", () => {
    expect(() => {
      validatePasswordStrength("correct horse battery staple");
    }).not.toThrow();
  });

  it.each([
    ["short", "abc123", fa.auth.passwordTooShort],
    ["all digits", "123456789012", fa.auth.passwordAllDigits],
    ["common", "password123", fa.auth.passwordTooCommon],
  ])("rejects %s with the matching Persian hint", (_label, password, hint) => {
    try {
      validatePasswordStrength(password);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).detail?.password).toBe(hint);
    }
  });

  it("rejects absurdly long passwords (hash DoS)", () => {
    expect(() => {
      validatePasswordStrength("a".repeat(129));
    }).toThrow(AppError);
  });
});

describe("CSRF origin check", () => {
  it("accepts our own origin", () => {
    const request = new Request("http://localhost:3000/x", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    });
    expect(() => {
      assertTrustedOrigin(request);
    }).not.toThrow();
  });

  it("rejects foreign origins and missing origins", () => {
    const foreign = new Request("http://localhost:3000/x", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(() => {
      assertTrustedOrigin(foreign);
    }).toThrow(AppError);
    expect(() => {
      assertTrustedOrigin(
        new Request("http://localhost:3000/x", { method: "POST" }),
      );
    }).toThrow(AppError);
  });
});

describe("dev-only providers", () => {
  it("console providers work in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(getEmailProvider()).toBeDefined();
    expect(getSmsProvider()).toBeDefined();
  });

  it("console providers are impossible to enable in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => {
      getEmailProvider();
    }).toThrow(/production/);
    expect(() => {
      getSmsProvider();
    }).toThrow(/production/);
  });
});
