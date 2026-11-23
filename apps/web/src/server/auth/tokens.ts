import { randomBytes, createHash } from "node:crypto";

/** Opaque 256-bit token; only its SHA-256 hash is ever stored. */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
