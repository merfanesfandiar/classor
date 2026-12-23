import { randomUUID } from "node:crypto";
import { timingSafeEqual } from "node:crypto";
import pino from "pino";
import { z } from "zod";
import { logger } from "./handler.ts";

export interface InternalContext {
  requestId: string;
  log: pino.Logger;
}

function validToken(provided: string | null): boolean {
  const expected = process.env.PROCESSING_INTERNAL_TOKEN;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Internal web endpoints called by the Python worker. They are not user
 * sessions: authentication is the shared private-network secret. They never
 * accept a user id from the caller; ownership is resolved from the job row.
 */
export async function handleInternalApi(
  request: Request,
  fn: (ctx: InternalContext) => Promise<Response>,
): Promise<Response> {
  const requestId = randomUUID();
  const url = new URL(request.url);
  const log = logger.child({
    requestId,
    method: request.method,
    path: url.pathname,
    internal: true,
  });
  const startedAt = Date.now();
  try {
    if (!validToken(request.headers.get("x-internal-token"))) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", requestId } },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    const response = await fn({ requestId, log });
    log.info(
      { status: response.status, durationMs: Date.now() - startedAt },
      "internal api request",
    );
    response.headers.set("x-request-id", requestId);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    if (error instanceof z.ZodError) {
      log.warn({ issues: error.issues.length }, "internal validation failed");
      return Response.json(
        { error: { code: "VALIDATION_FAILED", requestId } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    log.error({ err: error }, "unhandled internal api error");
    return Response.json(
      { error: { code: "INTERNAL", requestId } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function parseInternalJson<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  const raw: unknown = await request.json();
  return schema.parse(raw);
}
