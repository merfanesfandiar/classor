import { z } from "zod";
import { fa } from "../../i18n/fa.ts";
import { AppError } from "../api/errors.ts";

const MIN_LENGTH = 8;
const MAX_LENGTH = 128;

// Small embedded blocklist; length is the primary policy (NIST-style), composition
// rules are deliberately avoided because they annoy without adding real strength.
const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "11111111",
  "00000000",
  "iloveyou",
  "admin123",
  "welcome1",
  "12341234",
  "abcd1234",
  "87654321",
  "12121212",
  "654321",
  "66666666",
  "88888888",
  "123456789a",
  "a123456789",
  "qqqqqqqq",
  "asdfghjkl",
  "zxcvbnm",
]);

export function validatePasswordStrength(password: string): void {
  if (password.length < MIN_LENGTH) {
    throw new AppError("VALIDATION_FAILED", {
      password: fa.auth.passwordTooShort,
    });
  }
  if (password.length > MAX_LENGTH) {
    throw new AppError("VALIDATION_FAILED", {
      password: fa.auth.passwordTooLong,
    });
  }
  if (/^\d+$/.test(password)) {
    throw new AppError("VALIDATION_FAILED", {
      password: fa.auth.passwordAllDigits,
    });
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new AppError("VALIDATION_FAILED", {
      password: fa.auth.passwordTooCommon,
    });
  }
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: fa.auth.emailInvalid }));

export const credentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(MAX_LENGTH),
});

export const signupSchema = credentialsSchema;

export const resetRequestSchema = z.object({ email: emailSchema });

export const resetConfirmSchema = z.object({
  token: z.string().min(1).max(128),
  password: z.string().min(1).max(MAX_LENGTH),
});
