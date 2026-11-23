import argon2 from "@node-rs/argon2";

// The package declares Algorithm as an ambient const enum, which
// verbatimModuleSyntax forbids naming. 2 is its Argon2id member value.
const ARGON2ID = 2 as const;

// OWASP-recommended Argon2id baseline: 19 MiB, 2 iterations, 1 lane.
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  return argon2.verify(passwordHash, password);
}
