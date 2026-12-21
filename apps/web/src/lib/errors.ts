/**
 * Safe error sanitization utilities.
 * Never expose stack traces, credentials, tokens, or internal implementation
 * details to end users.
 */

export class AppError extends Error {
  public readonly code: string;
  public readonly userMessage: string;

  constructor(code: string, userMessage: string) {
    super(userMessage);
    this.name = "AppError";
    this.code = code;
    this.userMessage = userMessage;
  }
}

const SENSITIVE_PATTERNS = [
  /bearer\s+[a-z0-9._-]+/i,
  /sk-[a-z0-9_-]{8,}/i,
  /postgres(ql)?:\/\/\S+/i,
  /redis:\/\/\S+/i,
  /password\s*[:=]/i,
  /secret\s*[:=]/i,
  /\bat\s+[\w.$]+\s*\([^)]*:\d+:\d+\)/i,
  /TypeError:|ReferenceError:|SyntaxError:/,
];

export function toSafeErrorMessage(
  error: unknown,
  fallback = "Something went wrong while completing your request. Please try again."
): string {
  if (error instanceof AppError) {
    return error.userMessage;
  }

  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return "The request was cancelled.";
    }
    const raw = error.message || "";
    const looksSensitiveOrInternal =
      raw.length === 0 ||
      raw.length > 220 ||
      SENSITIVE_PATTERNS.some((pattern) => pattern.test(raw));
    if (looksSensitiveOrInternal) {
      return fallback;
    }
    return raw;
  }

  return fallback;
}

