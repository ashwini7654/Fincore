import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { emitStructuredLog, MetricsRegistry } from "./observability/telemetry.js";

export interface CreateAppOptions {
  aiEnabled?: boolean;
  metrics?: MetricsRegistry;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");

  const metrics = options.metrics ?? new MetricsRegistry();
  const isAiEnabled = () =>
    options.aiEnabled !== undefined
      ? options.aiEnabled
      : process.env.AI_ENABLED !== "false";

  const corsOrigin = process.env.API_CORS_ORIGIN || "http://localhost:3000";
  app.use(cors({ origin: corsOrigin.split(",").map((o) => o.trim()) }));
  app.use(express.json({ limit: "1mb" }));

  // Correlation & trace ID propagation + HTTP latency/error metrics
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    const corrId = req.header("x-correlation-id")?.trim() || randomUUID();
    const traceId = req.header("x-trace-id")?.trim() || randomUUID();

    res.locals.correlationId = corrId;
    res.locals.traceId = traceId;
    res.setHeader("X-Correlation-Id", corrId);
    res.setHeader("X-Trace-Id", traceId);

    res.on("finish", () => {
      const durationMs = performance.now() - start;
      metrics.httpRequestsTotal += 1;
      metrics.httpLatencyMsSum += durationMs;
      if (res.statusCode >= 500) metrics.httpErrorsTotal += 1;
      emitStructuredLog("info", "http_request", {
        correlationId: corrId,
        traceId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.14.0",
      aiEnabled: isAiEnabled(),
      simulatedMode: process.env.SIMULATED_MODE !== "false",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/metrics", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.status(200).send(metrics.toPrometheusText());
  });

  // Core financial endpoint (always stays operational even if AI kill-switch is active)
  app.get("/api/v1/core/status", (_req: Request, res: Response) => {
    res.status(200).json({
      data: {
        coreBanking: "operational",
        aiEnabled: isAiEnabled(),
        simulatedMode: true,
      },
      meta: {
        correlationId: res.locals.correlationId,
        traceId: res.locals.traceId,
      },
    });
  });

  // AI endpoint protected by runtime kill-switch (`AI_ENABLED=false`)
  app.post("/api/v1/ai/query", (_req: Request, res: Response) => {
    metrics.aiRequestsTotal += 1;
    if (!isAiEnabled()) {
      res.status(503).json({
        error: {
          code: "AI_DISABLED",
          message: "AI features are currently disabled via kill-switch. Core banking workflows remain operational.",
          correlationId: res.locals.correlationId,
        },
      });
      return;
    }
    metrics.aiTokensTotal += 48;
    res.status(200).json({
      data: {
        answer: "Deterministic mock response (synthetic data only).",
        usedFallback: true,
      },
      meta: {
        correlationId: res.locals.correlationId,
        traceId: res.locals.traceId,
      },
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Requested route does not exist.",
        correlationId: res.locals.correlationId,
      },
    });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    emitStructuredLog("error", "unhandled_error", {
      errorName: err.name,
      correlationId: res.locals.correlationId,
    });
    res.status(500).json({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
        correlationId: res.locals.correlationId,
      },
    });
  });

  return app;
}
