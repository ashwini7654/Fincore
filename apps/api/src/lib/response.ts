import type { Response } from "express";
import type { PaginationMeta } from "./pagination.js";

export interface ApiSuccessMeta {
  correlationId: string;
  apiVersion: "v1";
  simulated: true;
  timestamp: string;
  pagination?: PaginationMeta;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  pagination?: PaginationMeta
): void {
  const meta: ApiSuccessMeta = {
    correlationId: String(res.locals.correlationId ?? ""),
    apiVersion: "v1",
    simulated: true,
    timestamp: new Date().toISOString(),
    ...(pagination ? { pagination } : {}),
  };
  res.status(statusCode).json({ data, meta });
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): void {
  res.status(statusCode).json({
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      correlationId: String(res.locals.correlationId ?? ""),
    },
  });
}

