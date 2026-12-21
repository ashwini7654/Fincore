import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._:-]{6,64}$/;

export function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const incoming =
    req.header("x-correlation-id")?.trim() || req.header("x-request-id")?.trim();
  const correlationId =
    incoming && SAFE_ID_PATTERN.test(incoming) ? incoming : randomUUID();

  res.locals.correlationId = correlationId;
  res.setHeader("X-Correlation-Id", correlationId);
  res.setHeader("X-Request-Id", correlationId);
  next();
}

