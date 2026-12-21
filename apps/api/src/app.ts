import cors from "cors";
import express, { Router } from "express";
import { createAiRouter } from "./ai/ai.routes.js";
import { AiOrchestrator } from "./ai/orchestrator.js";
import {
  createConfiguredLlmProvider,
  type LlmProvider,
} from "./ai/provider.js";
import { loadConfig, type AppConfig } from "./config/env.js";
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
import type { FinCoreRepository } from "./repositories/fincore.repository.js";
import { InMemoryFinCoreRepository } from "./repositories/in-memory.repository.js";

export interface CreateAppOptions {
  config?: AppConfig;
  repository?: FinCoreRepository;
  llmProvider?: LlmProvider;
}

export function createApp(options: CreateAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const repo = options.repository ?? new InMemoryFinCoreRepository();
  const llmProvider =
    options.llmProvider ?? createConfiguredLlmProvider(config.ai);
  const aiOrchestrator = new AiOrchestrator(repo, config.ai, llmProvider);

  const app = express();
  app.disable("x-powered-by");

  app.use(correlationIdMiddleware);
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: "1mb" }));
  app.use(attachAuthContext);

  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.2.0",
      apiVersion: "v1",
      environment: config.appEnv,
      simulatedMode: config.simulatedMode,
      aiEnabled: config.ai.enabled,
      aiProvider: config.ai.provider,
      timestamp: new Date().toISOString(),
    });
  });

  const v1 = Router();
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

  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
