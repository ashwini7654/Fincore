import { Router } from "express";
import { z } from "zod";
import { paginate, paginationQuerySchema } from "../lib/pagination.js";
import { sendSuccess } from "../lib/response.js";
import { getAuthContext, requireRoles } from "../middleware/auth-context.js";
import { validateBody, validateQuery } from "../middleware/validate.js";
import type { FinCoreRepository } from "../repositories/fincore.repository.js";
import type { AiOrchestrator } from "./orchestrator.js";
import { listPromptMetadata } from "./prompts.js";
import { aiAssistRequestSchema } from "./schemas.js";

const aiRunsQuerySchema = paginationQuerySchema.extend({
  correlationId: z.string().trim().min(1).max(64).optional(),
  outcome: z
    .enum(["success", "fallback_success", "error", "disabled"])
    .optional(),
});

export function createAiRouter(
  repo: FinCoreRepository,
  orchestrator: AiOrchestrator
): Router {
  const router = Router();

  router.get("/prompts", (_req, res) => {
    sendSuccess(res, listPromptMetadata());
  });

  router.post(
    "/assist",
    validateBody(aiAssistRequestSchema),
    async (req, res, next) => {
      try {
        const auth = getAuthContext(res);
        const correlationId = String(res.locals.correlationId ?? "");
        const result = await orchestrator.execute(req.body, {
          correlationId,
          role: auth.role,
        });
        sendSuccess(res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/runs",
    requireRoles("ops_analyst", "finance_admin", "platform_admin"),
    validateQuery(aiRunsQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as z.infer<typeof aiRunsQuerySchema>;
        const runs = await repo.listAiRuns({
          correlationId: q.correlationId,
          outcome: q.outcome,
        });
        const { items, pagination } = paginate(runs, q.page, q.limit);
        sendSuccess(res, items, 200, pagination);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

