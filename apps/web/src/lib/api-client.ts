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
    this.name = "ApiClientError";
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

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

/** Same-origin fetch with the session cookie; errors arrive in the one API shape. */
export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const method = options.method ?? "GET";
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(options.body !== undefined
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(options.body),
          }
        : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiClientError("OFFLINE", fa.errors.offline);
  }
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

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, { method: "POST", body });
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, { method: "PATCH", body });
}

export function apiGet<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "GET" });
}

export function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "DELETE" });
}
