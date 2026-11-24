import { fa } from "@/i18n/fa";

export class ApiClientError extends Error {
  readonly code: string;
  readonly detail: Record<string, string> | undefined;
  readonly requestId: string | undefined;

  constructor(
    code: string,
    message: string,
    detail?: Record<string, string>,
    requestId?: string,
  ) {
    super(message);
    this.code = code;
    this.detail = detail;
    this.requestId = requestId;
  }
}

interface ErrorShape {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    detail?: Record<string, string>;
  };
}

/** Same-origin fetch with the session cookie; errors arrive in the one API shape. */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    | (T & ErrorShape)
    | null;
  if (!response.ok) {
    const error = data?.error;
    throw new ApiClientError(
      error?.code ?? "INTERNAL",
      error?.message ?? fa.errors.internal,
      error?.detail,
      error?.requestId,
    );
  }
  return data as T;
}
