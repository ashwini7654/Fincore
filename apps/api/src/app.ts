import { randomUUID, timingSafeEqual } from "node:crypto";
import cors from "cors";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import type { Redis } from "ioredis";
import type pg from "pg";
import { TransferReviewWorkflowOrchestrator } from "./agent/transfer-workflow.js";
import { createAgentWorkflowRouter } from "./agent/workflow.routes.js";
import { createAiRouter } from "./ai/ai.routes.js";
import { AiOrchestrator } from "./ai/orchestrator.js";
import {
  createConfiguredLlmProvider,
  type LlmProvider,
} from "./ai/provider.js";
import { createAiSecurityRouter } from "./ai-security/ai-security.routes.js";
import { AiApprovalQueue } from "./ai-security/human-approval.js";
import { ImmutableAuditLog } from "./auth/audit.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import { AuthStore } from "./auth/auth.store.js";
import { isRedisReachable } from "./cache/redis.js";
import { loadConfig, type AppConfig } from "./config/env.js";
import { isDatabaseReachable } from "./db/pool.js";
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
import { attachAuthContext } from "./middleware/auth-context.js";
import { correlationIdMiddleware } from "./middleware/correlation-id.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { createAccountsRouter } from "./modules/accounts/accounts.routes.js";
import { createBeneficiariesRouter } from "./modules/beneficiaries/beneficiaries.routes.js";
import { createDisputesRouter } from "./modules/disputes/disputes.routes.js";
import { createPaymentIntentsRouter } from "./modules/payment-intents/payment-intents.routes.js";
import { createRefundsRouter } from "./modules/refunds/refunds.routes.js";
import { createReversalsRouter } from "./modules/reversals/reversals.routes.js";
import { createStatementsRouter } from "./modules/statements/statements.routes.js";
import { createTransfersRouter } from "./modules/transfers/transfers.routes.js";
import { createWalletsRouter } from "./modules/wallets/wallets.routes.js";
import { emitStructuredLog, MetricsRegistry } from "./observability/telemetry.js";
import type { FinCoreRepository } from "./repositories/fincore.repository.js";
import { InMemoryFinCoreRepository } from "./repositories/in-memory.repository.js";
import { TransferConsistencyEngine } from "./transfers/consistency-engine.js";
import { createConsistencyTransfersRouter } from "./transfers/transfers.routes.js";

export interface CreateAppOptions {
  // Assessment 02 — Financial REST APIs & AI orchestration
  config?: AppConfig;
  pool?: pg.Pool;
  redis?: Redis | null;
  repository?: FinCoreRepository;
  llmProvider?: LlmProvider;

  // Assessment 04 — Identity, RBAC, MFA & AI security
  jwtSecret?: string;
  accessTokenTtlSeconds?: number;
  reauthMaxAgeSeconds?: number;
  authRateLimitMax?: number;
  aiRateLimitMax?: number;
  store?: AuthStore;
  auditLog?: ImmutableAuditLog;
  approvalQueue?: AiApprovalQueue;

  // Assessment 07 — Transfer consistency & agentic workflow
  engine?: TransferConsistencyEngine;
  orchestrator?: TransferReviewWorkflowOrchestrator;

  // Assessment 08 — Integrations & MCP tool registry
  payments?: PaymentProviderAdapter;
  notifications?: NotificationAdapter;
  webhookStore?: WebhookEventStore;
  webhookSecret?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;

  // Assessment 14 — Deployment hardening & observability
  aiEnabled?: boolean;
  metrics?: MetricsRegistry;
}

export function createApp(options: CreateAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const repo = options.repository ?? new InMemoryFinCoreRepository();
  const llmProvider =
    options.llmProvider ?? createConfiguredLlmProvider(config.ai);
  const aiOrchestrator = new AiOrchestrator(repo, config.ai, llmProvider);

  const jwtSecret = options.jwtSecret || config.jwtAccessSecret;
  const store = options.store ?? new AuthStore(true);
  const auditLog = options.auditLog ?? new ImmutableAuditLog();
  const approvalQueue = options.approvalQueue ?? new AiApprovalQueue();

  const engine = options.engine ?? new TransferConsistencyEngine(true);
  const workflowOrchestrator =
    options.orchestrator ?? new TransferReviewWorkflowOrchestrator(engine);

  const payments = options.payments ?? new MockPaymentProviderAdapter();
  const notifications = options.notifications ?? new MockNotificationAdapter();
  const webhookStore = options.webhookStore ?? new WebhookEventStore();
  const webhookSecret = options.webhookSecret || config.paymentWebhookSecret;
  const mcpRegistry = new FinCoreMcpToolRegistry(payments, notifications);

  const metrics = options.metrics ?? new MetricsRegistry();
  const isAiEnabled = () =>
    options.aiEnabled !== undefined
      ? options.aiEnabled
      : process.env.AI_ENABLED !== "false";

  const app = express();
  app.disable("x-powered-by");

  app.use(correlationIdMiddleware);
  app.use(cors({ origin: config.corsOrigins }));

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

  // Trace ID propagation + HTTP latency/error metrics
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    const traceId = req.header("x-trace-id")?.trim() || randomUUID();
    res.locals.traceId = traceId;
    res.setHeader("X-Trace-Id", traceId);

    res.on("finish", () => {
      const durationMs = performance.now() - start;
      metrics.httpRequestsTotal += 1;
      metrics.httpLatencyMsSum += durationMs;
      if (res.statusCode >= 500) metrics.httpErrorsTotal += 1;
      emitStructuredLog("info", "http_request", {
        correlationId: String(res.locals.correlationId ?? ""),
        traceId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    next();
  });

  app.use(attachAuthContext);

  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.14.0",
      apiVersion: "v1",
      environment: config.appEnv,
      simulatedMode: config.simulatedMode,
      aiEnabled: isAiEnabled(),
      aiProvider: config.ai.provider,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", async (_req: Request, res: Response) => {
    const dbConfigured = Boolean(options.pool);
    const redisConfigured = Boolean(options.redis);
    const [dbOk, redisOk] = await Promise.all([
      options.pool ? isDatabaseReachable(options.pool) : Promise.resolve(true),
      options.redis ? isRedisReachable(options.redis) : Promise.resolve(true),
    ]);
    const allOk = dbOk && redisOk;

    res.status(allOk ? 200 : 503).json({
      status: allOk ? "ready" : "not_ready",
      service: "fincore-api",
      checks: {
        database: dbConfigured ? (dbOk ? "ok" : "unreachable") : "not_configured",
        redis: redisConfigured ? (redisOk ? "ok" : "unreachable") : "not_configured",
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/metrics", (req: Request, res: Response) => {
    if (config.metricsToken) {
      const authHeader = req.header("authorization") ?? "";
      const provided = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const expectedBuf = Buffer.from(config.metricsToken);
      const providedBuf = Buffer.from(provided);
      const authorized =
        expectedBuf.length === providedBuf.length &&
        timingSafeEqual(expectedBuf, providedBuf);

      if (!authorized) {
        res.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Valid bearer token required to access /metrics.",
            correlationId: res.locals.correlationId,
          },
        });
        return;
      }
    }

    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.status(200).send(metrics.toPrometheusText());
  });

  const v1 = Router();

  // Assessment 02 — Financial REST APIs
  v1.use("/accounts", createAccountsRouter(repo));
  v1.use("/wallets", createWalletsRouter(repo));
  v1.use("/beneficiaries", createBeneficiariesRouter(repo));
  v1.use("/transfers", createTransfersRouter(repo));
  v1.use("/payment-intents", createPaymentIntentsRouter(repo));
  v1.use("/refunds", createRefundsRouter(repo));
  v1.use("/reversals", createReversalsRouter(repo));
  v1.use("/disputes", createDisputesRouter(repo));
  v1.use("/statements", createStatementsRouter(repo));
  v1.use("/ai", createAiRouter(repo, aiOrchestrator));

  // Assessment 04 — Identity, RBAC, MFA & AI security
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

  // Assessment 07 — Transfer consistency & agentic workflow
  v1.use("/consistency", createConsistencyTransfersRouter(engine));
  v1.use("/agent", createAgentWorkflowRouter(workflowOrchestrator));

  // Assessment 08 — Integrations & MCP tools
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

  // Assessment 14 — Core status & AI kill-switch endpoint
  v1.get("/core/status", (_req: Request, res: Response) => {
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

  v1.post("/ai/query", (_req: Request, res: Response) => {
    metrics.aiRequestsTotal += 1;
    if (!isAiEnabled()) {
      res.status(503).json({
        error: {
          code: "AI_DISABLED",
          message:
            "AI features are currently disabled via kill-switch. Core banking workflows remain operational.",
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

  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
