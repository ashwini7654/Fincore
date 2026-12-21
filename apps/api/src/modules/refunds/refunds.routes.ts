import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  paymentIntentId: z.string().trim().min(1).optional(),
  walletId: z.string().trim().min(1).optional(),
});

const createRefundSchema = z.object({
  paymentIntentId: z.string().trim().min(1),
  amountCents: z.number().int().positive(),
  reason: z.string().trim().min(3).max(200),
});

export function createRefundsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listRefunds({
        paymentIntentId: q.paymentIntentId,
        walletId: q.walletId,
      });
      const { items, pagination } = paginate(list, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const refund = await repo.getRefundById(req.params.id);
      if (!refund) throw Errors.notFound("Refund not found.");
      sendSuccess(res, refund);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", validateBody(createRefundSchema), async (req, res, next) => {
    try {
      const intent = await repo.getPaymentIntentById(req.body.paymentIntentId);
      if (!intent) throw Errors.notFound("Payment intent not found.");
      if (intent.status !== "succeeded") {
        throw Errors.unprocessable(
          "Only succeeded payment intents can be refunded.",
          "INVALID_STATE_TRANSITION"
        );
      }

      const remaining = intent.amountCents - intent.refundedCents;
      if (req.body.amountCents > remaining) {
        throw Errors.unprocessable(
          "Refund amount exceeds the remaining refundable amount.",
          "REFUND_EXCEEDS_AMOUNT"
        );
      }

      const wallet = await repo.getWalletById(intent.walletId);
      if (!wallet) throw Errors.notFound("Wallet not found.");

      const now = new Date().toISOString();
      const refund = await repo.createRefund({
        id: `ref_${randomUUID().slice(0, 8)}`,
        paymentIntentId: intent.id,
        walletId: wallet.id,
        amountCents: req.body.amountCents,
        currency: intent.currency,
        reason: req.body.reason,
        status: "succeeded",
        createdAt: now,
      });

      await repo.updatePaymentIntent(intent.id, {
        refundedCents: intent.refundedCents + req.body.amountCents,
        updatedAt: now,
      });
      await repo.updateWallet(wallet.id, {
        balanceCents: wallet.balanceCents + req.body.amountCents,
        availableCents: wallet.availableCents + req.body.amountCents,
        updatedAt: now,
      });

      sendSuccess(res, refund, 201);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

