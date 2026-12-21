import { AppError } from "./errors";

const DEFAULT_TIMEOUT_MS = 10_000;

export function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000"
  ).replace(/\/+$/, "");
}

export function getAnalyticsBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_ANALYTICS_BASE_URL || "http://localhost:8000"
  ).replace(/\/+$/, "");
}

export function isMockDataMode(): boolean {
  if (process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true") return true;
  if (process.env.NEXT_PUBLIC_USE_MOCK_DATA === "false") return false;
  return process.env.NODE_ENV === "test";
}

function generateCorrelationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  timeoutMs?: number;
  baseUrl?: string;
}

interface ApiEnvelope<T> {
  data: T;
  meta?: { correlationId?: string; traceId?: string };
  error?: { code?: string; message?: string; correlationId?: string };
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    baseUrl = getApiBaseUrl(),
    headers: customHeaders,
    ...rest
  } = options;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(customHeaders);
  if (!headers.has("X-Correlation-Id")) {
    headers.set("X-Correlation-Id", generateCorrelationId());
  }
  if (body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...rest,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options.signal ?? controller.signal,
    });

    const contentType = response.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    const payload = isJson
      ? ((await response.json()) as ApiEnvelope<T>)
      : null;

    if (!response.ok) {
      const code = payload?.error?.code ?? `HTTP_${response.status}`;
      const message =
        payload?.error?.message ??
        `Request failed with status ${response.status}.`;
      throw new AppError(code, message);
    }

    if (payload && "data" in payload) {
      return payload.data;
    }

    return payload as T;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError("REQUEST_TIMEOUT", "The API request timed out. Please retry.");
    }
    throw new AppError(
      "NETWORK_ERROR",
      "Unable to reach the FinCore API right now. Please retry."
    );
  } finally {
    clearTimeout(timeout);
  }
}
