import { fa } from "../../i18n/fa.ts";
import { AppError } from "../api/errors.ts";
import { clientIp } from "../api/handler.ts";
import { forUser } from "../data/scope.ts";
import {
  createResetToken,
  findResetTokenByHash,
  markResetTokenUsed,
} from "../data/reset-tokens.ts";
import {
  createUser,
  findUserByEmail,
  updateUserPassword,
} from "../data/users.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import {
  clearAuthFailures,
  consumeRateLimit,
  isLockedOut,
  recordAuthFailure,
} from "./rate-limit.ts";
import {
  authenticateRequest,
  rotateSessionOnLogin,
  startSession,
} from "./session.ts";
import { generateOpaqueToken, hashToken } from "./tokens.ts";
import { validatePasswordStrength } from "./validation.ts";
import { getEmailProvider } from "./providers/email.ts";
import type { User } from "../db/schema.ts";

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

// Equalizes response timing between "email exists" and "email unknown" paths.
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(generateOpaqueToken());
  return dummyHash;
}

function identityHash(email: string): string {
  return hashToken(email);
}

export interface AuthResult {
  cookie: string | null;
  message: string;
  user?: { id: string; email: string };
}

export async function signup(
  request: Request,
  email: string,
  password: string,
): Promise<AuthResult> {
  const ipLimit = await consumeRateLimit(
    `signup:ip:${clientIp(request)}`,
    5,
    60 * 60,
  );
  if (!ipLimit.allowed) throw new AppError("RATE_LIMITED");
  validatePasswordStrength(password);

  const existing = await findUserByEmail(email);
  if (existing) {
    await verifyPassword(await getDummyHash(), password);
    await getEmailProvider().sendExistingAccountNotice(email);
    // Same public shape as success; no session is created for an existing account.
    return { cookie: null, message: fa.auth.signupDone };
  }

  const user = await createUser(email, await hashPassword(password));
  const { token } = await startSession(user.id);
  return {
    cookie: token,
    message: fa.auth.signupDone,
    user: { id: user.id, email: user.email },
  };
}

export async function login(
  request: Request,
  email: string,
  password: string,
): Promise<AuthResult> {
  const ident = identityHash(email);
  if (await isLockedOut(ident)) throw new AppError("LOCKED_OUT");
  const ipLimit = await consumeRateLimit(
    `login:ip:${clientIp(request)}`,
    20,
    5 * 60,
  );
  if (!ipLimit.allowed) throw new AppError("RATE_LIMITED");
  const emailLimit = await consumeRateLimit(
    `login:email:${ident}`,
    20,
    15 * 60,
  );
  if (!emailLimit.allowed) throw new AppError("RATE_LIMITED");

  const user = await findUserByEmail(email);
  const ok = user
    ? await verifyPassword(user.passwordHash, password)
    : await verifyPassword(await getDummyHash(), password).then(() => false);

  if (!user || !ok) {
    await recordAuthFailure(ident);
    throw new AppError("INVALID_CREDENTIALS");
  }

  await clearAuthFailures(ident);
  const { token } = await rotateSessionOnLogin(request, user.id);
  return {
    cookie: token,
    message: fa.auth.loginSubtitle,
    user: { id: user.id, email: user.email },
  };
}

export async function logout(request: Request): Promise<AuthResult> {
  const context = await authenticateRequest(request);
  if (context) {
    await forUser(context.user.id).sessions.delete(context.session.id);
  }
  return { cookie: null, message: fa.common.back };
}

export async function logoutAll(request: Request): Promise<AuthResult> {
  const context = await authenticateRequest(request);
  if (!context) throw new AppError("UNAUTHORIZED");
  const scope = forUser(context.user.id);
  await scope.sessions.deleteAll();
  await scope.resetTokens.deleteAll();
  return { cookie: null, message: fa.auth.logoutAll };
}

export async function requestPasswordReset(
  request: Request,
  email: string,
): Promise<AuthResult> {
  const ident = identityHash(email);
  const ipLimit = await consumeRateLimit(
    `reset:ip:${clientIp(request)}`,
    5,
    15 * 60,
  );
  if (!ipLimit.allowed) throw new AppError("RATE_LIMITED");
  const emailLimit = await consumeRateLimit(`reset:email:${ident}`, 3, 15 * 60);
  if (!emailLimit.allowed) throw new AppError("RATE_LIMITED");

  const user = await findUserByEmail(email);
  if (user) {
    const scope = forUser(user.id);
    await scope.resetTokens.deleteAll();
    const token = generateOpaqueToken();
    await createResetToken(
      user.id,
      hashToken(token),
      new Date(Date.now() + RESET_TOKEN_TTL_MS),
    );
    const appUrl = process.env.APP_URL ?? "http://localhost:3000";
    await getEmailProvider().sendPasswordReset(
      user.email,
      `${appUrl}/reset-password?token=${token}`,
    );
  }
  // Identical response whether or not the account exists.
  return { cookie: null, message: fa.auth.forgotDone };
}

export async function confirmPasswordReset(
  token: string,
  password: string,
): Promise<AuthResult> {
  validatePasswordStrength(password);
  const record = await findResetTokenByHash(hashToken(token));
  if (
    !record ||
    record.usedAt !== null ||
    record.expiresAt.getTime() <= Date.now()
  ) {
    throw new AppError("RESET_TOKEN_INVALID");
  }
  const consumed = await markResetTokenUsed(record.userId, record.id);
  if (!consumed) throw new AppError("RESET_TOKEN_INVALID");

  await updateUserPassword(record.userId, await hashPassword(password));
  const scope = forUser(record.userId);
  await scope.sessions.deleteAll();
  await scope.resetTokens.deleteAll();

  const { token: sessionToken } = await startSession(record.userId);
  return { cookie: sessionToken, message: fa.auth.resetDone };
}

export async function currentUser(request: Request): Promise<User> {
  const context = await authenticateRequest(request);
  if (!context) throw new AppError("UNAUTHORIZED");
  return context.user;
}

export { clearedSessionCookie, sessionCookie } from "./session.ts";
