import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  walletId: z.string().trim().min(1).optional(),
  status: z
    .enum(["requires_confirmation", "succeeded", "cancelled", "failed"])
    .optional(),
});

const createIntentSchema = z.object({
  walletId: z.string().trim().min(1),
  amountCents: z.number().int().positive().max(2_500_000),
  currency: z.enum(["USD", "EUR", "GBP"]),
  merchantName: z.string().trim().min(2).max(80),
  description: z.string().trim().min(3).max(160),
  idempotencyKey: z.string().trim().min(6).max(100).optional(),
});

export function createPaymentIntentsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listPaymentIntents({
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
      const intent = await repo.getPaymentIntentById(req.params.id);
      if (!intent) throw Errors.notFound("Payment intent not found.");
      sendSuccess(res, intent);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", validateBody(createIntentSchema), async (req, res, next) => {
    try {
      const idempotencyKey =
        req.header("idempotency-key")?.trim() || req.body.idempotencyKey;
      if (idempotencyKey) {
        const existing =
          await repo.getPaymentIntentByIdempotencyKey(idempotencyKey);
        if (existing) {
          sendSuccess(res, existing, 200);
          return;
        }
      }

      const wallet = await repo.getWalletById(req.body.walletId);
      if (!wallet) throw Errors.notFound("Wallet not found.");
      if (wallet.currency !== req.body.currency) {
        throw Errors.unprocessable(
          "Payment intent currency must match wallet currency.",
          "CURRENCY_MISMATCH"
        );
      }

      const now = new Date().toISOString();
      const intent = await repo.createPaymentIntent({
        id: `pi_${randomUUID().slice(0, 8)}`,
        walletId: wallet.id,
        amountCents: req.body.amountCents,
        currency: req.body.currency,
        merchantName: req.body.merchantName,
        description: req.body.description,
        status: "requires_confirmation",
        refundedCents: 0,
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      });
      sendSuccess(res, intent, 201);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/confirm", async (req, res, next) => {
    try {
      const intent = await repo.getPaymentIntentById(req.params.id);
      if (!intent) throw Errors.notFound("Payment intent not found.");
      if (intent.status !== "requires_confirmation") {
        throw Errors.conflict(
          `Cannot confirm payment intent in "${intent.status}" state.`,
          "INVALID_STATE_TRANSITION"
        );
      }

      const wallet = await repo.getWalletById(intent.walletId);
      if (!wallet) throw Errors.notFound("Wallet not found.");
      if (intent.amountCents > wallet.availableCents) {
        throw Errors.unprocessable(
          "Insufficient available simulated balance to confirm payment intent.",
          "INSUFFICIENT_FUNDS"
        );
      }

      const now = new Date().toISOString();
      await repo.updateWallet(wallet.id, {
        balanceCents: wallet.balanceCents - intent.amountCents,
        availableCents: wallet.availableCents - intent.amountCents,
        updatedAt: now,
      });
      const updated = await repo.updatePaymentIntent(intent.id, {
        status: "succeeded",
        updatedAt: now,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/cancel", async (req, res, next) => {
    try {
      const intent = await repo.getPaymentIntentById(req.params.id);
      if (!intent) throw Errors.notFound("Payment intent not found.");
      if (intent.status !== "requires_confirmation") {
        throw Errors.conflict(
          `Cannot cancel payment intent in "${intent.status}" state.`,
          "INVALID_STATE_TRANSITION"
        );
      }
      const updated = await repo.updatePaymentIntent(intent.id, {
        status: "cancelled",
        updatedAt: new Date().toISOString(),
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

