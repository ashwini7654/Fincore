import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { requireRoles } from "../../middleware/auth-context.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  walletId: z.string().trim().min(1).optional(),
  status: z.enum(["open", "under_review", "resolved", "rejected"]).optional(),
});

const createDisputeSchema = z.object({
  referenceId: z.string().trim().min(1),
  walletId: z.string().trim().min(1),
  amountCents: z.number().int().positive(),
  currency: z.enum(["USD", "EUR", "GBP"]),
  reason: z.string().trim().min(3).max(80),
  description: z.string().trim().min(10).max(500),
});

const updateDisputeStatusSchema = z.object({
  status: z.enum(["open", "under_review", "resolved", "rejected"]),
  resolutionNote: z.string().trim().max(400).optional(),
});

export function createDisputesRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listDisputes({
        walletId: q.walletId,
        status: q.status,
      });
      const { items, pagination } = paginate(list, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const dispute = await repo.getDisputeById(req.params.id);
      if (!dispute) throw Errors.notFound("Dispute not found.");
      sendSuccess(res, dispute);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createDisputeSchema),
    async (req, res, next) => {
      try {
        const wallet = await repo.getWalletById(req.body.walletId);
        if (!wallet) throw Errors.notFound("Wallet not found.");
        const now = new Date().toISOString();
        const dispute = await repo.createDispute({
          id: `dsp_${randomUUID().slice(0, 8)}`,
          referenceId: req.body.referenceId,
          walletId: wallet.id,
          amountCents: req.body.amountCents,
          currency: req.body.currency,
          reason: req.body.reason,
          description: req.body.description,
          status: "open",
          createdAt: now,
          updatedAt: now,
        });
        sendSuccess(res, dispute, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/:id/status",
    requireRoles("ops_analyst", "finance_admin", "platform_admin"),
    validateBody(updateDisputeStatusSchema),
    async (req, res, next) => {
      try {
        const updated = await repo.updateDispute(req.params.id, {
          status: req.body.status,
          resolutionNote: req.body.resolutionNote,
          updatedAt: new Date().toISOString(),
        });
        if (!updated) throw Errors.notFound("Dispute not found.");
        sendSuccess(res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

