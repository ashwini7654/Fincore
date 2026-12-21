import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { createAiSecurityRouter } from "./ai-security/ai-security.routes.js";
import { AiApprovalQueue } from "./ai-security/human-approval.js";
import { ImmutableAuditLog } from "./auth/audit.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import { AuthStore } from "./auth/auth.store.js";

export interface CreateAppOptions {
  jwtSecret?: string;
  accessTokenTtlSeconds?: number;
  reauthMaxAgeSeconds?: number;
  authRateLimitMax?: number;
  aiRateLimitMax?: number;
  store?: AuthStore;
  auditLog?: ImmutableAuditLog;
  approvalQueue?: AiApprovalQueue;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");

  const jwtSecret =
    options.jwtSecret ||
    process.env.JWT_ACCESS_SECRET ||
    "dev_only_local_jwt_secret_change_me_min_32_chars";

  const store = options.store ?? new AuthStore(true);
  const auditLog = options.auditLog ?? new ImmutableAuditLog();
  const approvalQueue = options.approvalQueue ?? new AiApprovalQueue();

  const corsOrigin = process.env.API_CORS_ORIGIN || "http://localhost:3000";
  app.use(cors({ origin: corsOrigin.split(",").map((o) => o.trim()) }));
  app.use(express.json({ limit: "1mb" }));

  // Correlation ID middleware
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header("x-correlation-id")?.trim();
    const correlationId =
      incoming && /^[a-zA-Z0-9._:-]{6,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    res.locals.correlationId = correlationId;
    res.setHeader("X-Correlation-Id", correlationId);
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.4.0",
      environment: process.env.APP_ENV || process.env.NODE_ENV || "development",
      simulatedMode: process.env.SIMULATED_MODE !== "false",
      timestamp: new Date().toISOString(),
    });
  });

  const v1 = Router();
  v1.use(
    createAuthRouter({
      store,
      auditLog,
      jwtSecret,
      accessTokenTtlSeconds: options.accessTokenTtlSeconds,
      reauthMaxAgeSeconds: options.reauthMaxAgeSeconds,
      authRateLimitMax: options.authRateLimitMax,
    })
  );
  v1.use(
    "/ai",
    createAiSecurityRouter({
      store,
      auditLog,
      approvalQueue,
      jwtSecret,
      reauthMaxAgeSeconds: options.reauthMaxAgeSeconds,
      aiRateLimitMax: options.aiRateLimitMax,
    })
  );

  app.use("/api/v1", v1);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Requested route does not exist.",
        correlationId: String(res.locals.correlationId ?? ""),
      },
    });
  });

  app.use(
    (err: Error, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof SyntaxError && "status" in err) {
        res.status(400).json({
          error: {
            code: "INVALID_JSON",
            message: "Malformed JSON request body.",
            correlationId: String(res.locals.correlationId ?? ""),
          },
        });
        return;
      }
      console.error("[fincore-api] Unhandled error:", err.name);
      res.status(500).json({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
    }
  );

  return app;
}
