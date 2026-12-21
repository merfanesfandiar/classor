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
  TRANSCRIPT_NOT_READY: "TRANSCRIPT_NOT_READY",
  RUN_IN_PROGRESS: "RUN_IN_PROGRESS",
  NOTE_NOT_READY: "NOTE_NOT_READY",
  CONFIRM_OVERWRITE_EDITS: "CONFIRM_OVERWRITE_EDITS",
  BLOCK_NOT_FOUND: "BLOCK_NOT_FOUND",
  SECTION_NOT_FOUND: "SECTION_NOT_FOUND",
  BUDGET_EXCEEDED: "BUDGET_EXCEEDED",
  LLM_UNAVAILABLE: "LLM_UNAVAILABLE",
  LLM_RATE_LIMITED: "LLM_RATE_LIMITED",
  PROCESSING_UNAVAILABLE: "PROCESSING_UNAVAILABLE",
  NOTE_GENERATION_FAILED: "NOTE_GENERATION_FAILED",
  CONSENT_REQUIRED: "CONSENT_REQUIRED",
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
  TRANSCRIPT_NOT_READY: fa.notes.errors.transcriptNotReady,
  RUN_IN_PROGRESS: fa.notes.errors.runInProgress,
  NOTE_NOT_READY: fa.notes.errors.noteNotReady,
  CONFIRM_OVERWRITE_EDITS: fa.notes.errors.confirmOverwriteEdits,
  BLOCK_NOT_FOUND: fa.notes.errors.blockNotFound,
  SECTION_NOT_FOUND: fa.notes.errors.sectionNotFound,
  BUDGET_EXCEEDED: fa.notes.errors.budgetExceeded,
  LLM_UNAVAILABLE: fa.notes.errors.llmUnavailable,
  LLM_RATE_LIMITED: fa.notes.errors.llmRateLimited,
  PROCESSING_UNAVAILABLE: fa.notes.errors.processingUnavailable,
  NOTE_GENERATION_FAILED: fa.notes.errors.generationFailed,
  CONSENT_REQUIRED: fa.notes.privacyConsentRequired,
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
  TRANSCRIPT_NOT_READY: 409,
  RUN_IN_PROGRESS: 409,
  NOTE_NOT_READY: 409,
  CONFIRM_OVERWRITE_EDITS: 409,
  BLOCK_NOT_FOUND: 404,
  SECTION_NOT_FOUND: 404,
  BUDGET_EXCEEDED: 429,
  LLM_UNAVAILABLE: 503,
  LLM_RATE_LIMITED: 429,
  PROCESSING_UNAVAILABLE: 503,
  NOTE_GENERATION_FAILED: 422,
  CONSENT_REQUIRED: 400,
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
