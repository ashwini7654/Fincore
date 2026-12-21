/**
 * Typed HTTP error hierarchy + safe sanitization so stack traces, tokens,
 * credentials, or internal connection strings are never exposed to clients.
 */

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
  }
}

export const Errors = {
  badRequest: (message: string, details?: unknown, code = "VALIDATION_ERROR") =>
    new AppError(400, code, message, details),
  unauthorized: (message = "Authentication is required.", code = "UNAUTHORIZED") =>
    new AppError(401, code, message),
  forbidden: (
    message = "You do not have permission to perform this action.",
    code = "FORBIDDEN"
  ) => new AppError(403, code, message),
  notFound: (message = "Requested resource was not found.", code = "NOT_FOUND") =>
    new AppError(404, code, message),
  conflict: (message: string, code = "CONFLICT", details?: unknown) =>
    new AppError(409, code, message, details),
  unprocessable: (message: string, code = "BUSINESS_RULE_VIOLATION") =>
    new AppError(422, code, message),
  serviceUnavailable: (message: string, code = "SERVICE_UNAVAILABLE") =>
    new AppError(503, code, message),
};

const SENSITIVE_PATTERNS = [
  /bearer\s+[a-z0-9._-]+/gi,
  /sk-[a-z0-9_-]{8,}/gi,
  /postgres(ql)?:\/\/\S+/gi,
  /redis:\/\/\S+/gi,
  /(password|secret|api[_-]?key)\s*[:=]\s*\S+/gi,
];

export function redactSensitiveText(text: string): string {
  let clean = text;
  for (const pattern of SENSITIVE_PATTERNS) {
    clean = clean.replace(pattern, "[REDACTED]");
  }
  return clean;
}

