import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { TransferReviewWorkflowOrchestrator } from "./agent/transfer-workflow.js";
import { createAgentWorkflowRouter } from "./agent/workflow.routes.js";
import { TransferConsistencyEngine } from "./transfers/consistency-engine.js";
import { createConsistencyTransfersRouter } from "./transfers/transfers.routes.js";

export interface CreateAppOptions {
  engine?: TransferConsistencyEngine;
  orchestrator?: TransferReviewWorkflowOrchestrator;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");

  const engine = options.engine ?? new TransferConsistencyEngine(true);
  const orchestrator =
    options.orchestrator ?? new TransferReviewWorkflowOrchestrator(engine);

  const corsOrigin = process.env.API_CORS_ORIGIN || "http://localhost:3000";
  app.use(cors({ origin: corsOrigin.split(",").map((o) => o.trim()) }));
  app.use(express.json({ limit: "1mb" }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header("x-correlation-id")?.trim();
    const correlationId = incoming && incoming.length >= 4 ? incoming : randomUUID();
    res.locals.correlationId = correlationId;
    res.setHeader("X-Correlation-Id", correlationId);
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.7.0",
      environment: process.env.APP_ENV || process.env.NODE_ENV || "development",
      simulatedMode: process.env.SIMULATED_MODE !== "false",
      timestamp: new Date().toISOString(),
    });
  });

  const v1 = Router();
  v1.use("/consistency", createConsistencyTransfersRouter(engine));
  v1.use("/agent", createAgentWorkflowRouter(orchestrator));
  app.use("/api/v1", v1);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Requested route does not exist.",
      },
    });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[fincore-api] Unhandled error:", err.name);
    res.status(500).json({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  return app;
}
