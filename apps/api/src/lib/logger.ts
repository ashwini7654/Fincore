import { redactSensitiveText } from "./errors.js";

type LogLevel = "info" | "warn" | "error";

const REDACTED_KEYS = new Set([
  "password",
  "secret",
  "authorization",
  "apikey",
  "api_key",
  "token",
  "accesstoken",
  "refreshtoken",
  "prompt",
  "rawprompt",
]);

function sanitizeMeta(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(sanitizeMeta);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : sanitizeMeta(v);
    }
    return out;
  }
  return String(value);
}

export function log(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "fincore-api",
    message: redactSensitiveText(message),
    ...(meta ? { meta: sanitizeMeta(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else if (process.env.NODE_ENV !== "test") {
    console.log(line);
  }
}

