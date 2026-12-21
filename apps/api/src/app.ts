import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { createIntegrationsRouter } from "./integrations/integrations.routes.js";
import {
  MockNotificationAdapter,
  type NotificationAdapter,
} from "./integrations/notifications.js";
import {
  MockPaymentProviderAdapter,
  type PaymentProviderAdapter,
} from "./integrations/payment-provider.js";
import { WebhookEventStore } from "./integrations/webhooks.js";
import { createMcpRouter } from "./mcp/mcp.routes.js";
import { FinCoreMcpToolRegistry } from "./mcp/tool-registry.js";

export interface CreateAppOptions {
  payments?: PaymentProviderAdapter;
  notifications?: NotificationAdapter;
  webhookStore?: WebhookEventStore;
  webhookSecret?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");

  const payments = options.payments ?? new MockPaymentProviderAdapter();
  const notifications = options.notifications ?? new MockNotificationAdapter();
  const webhookStore = options.webhookStore ?? new WebhookEventStore();
  const webhookSecret =
    options.webhookSecret ||
    process.env.PAYMENT_WEBHOOK_SECRET ||
    "change_me_webhook_secret_placeholder";

  const mcpRegistry = new FinCoreMcpToolRegistry(payments, notifications);

  const corsOrigin = process.env.API_CORS_ORIGIN || "http://localhost:3000";
  app.use(cors({ origin: corsOrigin.split(",").map((o) => o.trim()) }));

  // Capture raw body for exact HMAC webhook signature verification
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, res, buf) => {
        if ((req as Request).originalUrl.includes("/webhooks/")) {
          (res as Response).locals.rawBody = buf.toString("utf8");
        }
      },
    })
  );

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
      version: "0.8.0",
      environment: process.env.APP_ENV || process.env.NODE_ENV || "development",
      simulatedMode: process.env.SIMULATED_MODE !== "false",
      timestamp: new Date().toISOString(),
    });
  });

  const v1 = Router();
  v1.use(
    "/integrations",
    createIntegrationsRouter({
      payments,
      notifications,
      webhookStore,
      webhookSecret,
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      retryBaseDelayMs: options.retryBaseDelayMs,
    })
  );
  v1.use("/mcp", createMcpRouter(mcpRegistry));
  app.use("/api/v1", v1);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Requested route does not exist." },
    });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[fincore-api] Unhandled error:", err.name);
    res.status(500).json({
      error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." },
    });
  });

  return app;
}
