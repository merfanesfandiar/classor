import { randomUUID } from "node:crypto";
import pino from "pino";
import type { z } from "zod";
import { assertTrustedOrigin } from "../auth/csrf.ts";
import { AppError, errorResponse } from "./errors.ts";

// Redaction is defense-in-depth: handlers must never log bodies or credentials anyway.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.cookie",
    "req.headers.authorization",
    "password",
    "token",
    "passwordHash",
    "tokenHash",
    "*.password",
    "*.token",
  ],
});

export interface ApiContext {
  requestId: string;
  log: pino.Logger;
}

/**
 * The single API pipeline: request ID, structured logging, CSRF origin check
 * on mutations, and one error shape for every failure. /api/v1 is the only
 * API surface; breaking changes go to /api/v2.
 */
export async function handleApi(
  request: Request,
  fn: (ctx: ApiContext) => Promise<Response>,
): Promise<Response> {
  const requestId = randomUUID();
  const url = new URL(request.url);
  const log = logger.child({
    requestId,
    method: request.method,
    path: url.pathname,
  });
  const startedAt = Date.now();
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      assertTrustedOrigin(request);
    }
    const response = await fn({ requestId, log });
    log.info(
      { status: response.status, durationMs: Date.now() - startedAt },
      "api request",
    );
    response.headers.set("x-request-id", requestId);
    return response;
  } catch (error) {
    if (error instanceof AppError) {
      log.warn({ code: error.code, status: error.status }, "api error");
    } else {
      log.error({ err: error }, "unhandled api error");
    }
    const response = errorResponse(error, requestId);
    response.headers.set("x-request-id", requestId);
    return response;
  }
}

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError("VALIDATION_FAILED");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AppError("VALIDATION_FAILED");
  }
  return result.data;
}

export function clientIp(request: Request): string {
  // Only our own reverse proxy sets X-Forwarded-For; deployments must strip client-supplied values.
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"
  );
}
