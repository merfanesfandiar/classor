import { fa } from "../../i18n/fa.ts";

/** Stable, machine-readable error codes. Messages are always natural Persian. */
export const ERROR_CODES = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  RATE_LIMITED: "RATE_LIMITED",
  LOCKED_OUT: "LOCKED_OUT",
  FORBIDDEN_ORIGIN: "FORBIDDEN_ORIGIN",
  UNAUTHORIZED: "UNAUTHORIZED",
  RESET_TOKEN_INVALID: "RESET_TOKEN_INVALID",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

const PUBLIC_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_FAILED: fa.errors.validation,
  INVALID_CREDENTIALS: fa.auth.invalidCredentials,
  RATE_LIMITED: fa.errors.rateLimited,
  LOCKED_OUT: fa.errors.lockedOut,
  FORBIDDEN_ORIGIN: fa.errors.forbiddenOrigin,
  UNAUTHORIZED: fa.errors.unauthorized,
  RESET_TOKEN_INVALID: fa.auth.resetInvalid,
  INTERNAL: fa.errors.internal,
};

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  INVALID_CREDENTIALS: 401,
  RATE_LIMITED: 429,
  LOCKED_OUT: 429,
  FORBIDDEN_ORIGIN: 403,
  UNAUTHORIZED: 401,
  RESET_TOKEN_INVALID: 400,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Extra public payload (e.g. a field hint) — never internals. */
  readonly detail: Record<string, string> | undefined;

  constructor(code: ErrorCode, detail?: Record<string, string>) {
    super(PUBLIC_MESSAGES[code]);
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.detail = detail;
  }
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    detail?: Record<string, string>;
  };
}

export function errorResponse(error: unknown, requestId: string): Response {
  const appError = error instanceof AppError ? error : new AppError("INTERNAL");
  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      requestId,
      ...(appError.detail ? { detail: appError.detail } : {}),
    },
  };
  return Response.json(body, {
    status: appError.status,
    headers: { "Cache-Control": "no-store" },
  });
}
