import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { log } from "../lib/logger.js";
import { sendError } from "../lib/response.js";

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, 404, "NOT_FOUND", "Requested route does not exist.");
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const correlationId = String(res.locals.correlationId ?? "");

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      log("error", "Operational server error", {
        correlationId,
        method: req.method,
        path: req.path,
        code: err.code,
        statusCode: err.statusCode,
      });
    }
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request validation failed.",
      details
    );
    return;
  }

  // Handle malformed JSON bodies from express.json() safely
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    sendError(res, 400, "INVALID_JSON", "Malformed JSON request body.");
    return;
  }

  log("error", "Unhandled API error", {
    correlationId,
    method: req.method,
    path: req.path,
    errorName: err instanceof Error ? err.name : "UnknownError",
    errorMessage: err instanceof Error ? err.message : String(err),
  });

  sendError(
    res,
    500,
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred."
  );
}

