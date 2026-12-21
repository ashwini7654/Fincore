import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  sourceWalletId: z.string().trim().min(1).optional(),
  status: z.enum(["pending", "completed", "failed", "reversed"]).optional(),
});

const createTransferSchema = z.object({
  sourceWalletId: z.string().trim().min(1),
  beneficiaryId: z.string().trim().min(1),
  amountCents: z.number().int().positive().max(2_500_000),
  currency: z.enum(["USD", "EUR", "GBP"]),
  description: z.string().trim().min(3).max(160),
  idempotencyKey: z.string().trim().min(6).max(100).optional(),
});

export function createTransfersRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listTransfers({
        sourceWalletId: q.sourceWalletId,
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
      const transfer = await repo.getTransferById(req.params.id);
      if (!transfer) throw Errors.notFound("Transfer not found.");
      sendSuccess(res, transfer);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createTransferSchema),
    async (req, res, next) => {
      try {
        const headerIdem = req.header("idempotency-key")?.trim();
        const idempotencyKey = headerIdem || req.body.idempotencyKey;

        if (idempotencyKey) {
          const existing = await repo.getTransferByIdempotencyKey(idempotencyKey);
          if (existing) {
            sendSuccess(res, existing, 200);
            return;
          }
        }

        const wallet = await repo.getWalletById(req.body.sourceWalletId);
        if (!wallet) throw Errors.notFound("Source wallet not found.");
        if (wallet.status !== "active") {
          throw Errors.unprocessable("Source wallet is frozen.", "WALLET_FROZEN");
        }
        if (wallet.currency !== req.body.currency) {
          throw Errors.unprocessable(
            "Transfer currency must match the source wallet currency.",
            "CURRENCY_MISMATCH"
          );
        }

        const beneficiary = await repo.getBeneficiaryById(req.body.beneficiaryId);
        if (!beneficiary) throw Errors.notFound("Beneficiary not found.");

        if (req.body.amountCents > wallet.availableCents) {
          throw Errors.unprocessable(
            "Insufficient available simulated balance.",
            "INSUFFICIENT_FUNDS"
          );
        }

        const now = new Date().toISOString();
        const suffix = randomUUID().slice(0, 6).toUpperCase();
        const transfer = await repo.createTransfer({
          id: `trf_${randomUUID().slice(0, 8)}`,
          reference: `FC-2026-${suffix}`,
          sourceWalletId: wallet.id,
          beneficiaryId: beneficiary.id,
          amountCents: req.body.amountCents,
          currency: req.body.currency,
          description: req.body.description,
          status: "completed",
          idempotencyKey,
          createdAt: now,
          updatedAt: now,
        });

        await repo.updateWallet(wallet.id, {
          balanceCents: wallet.balanceCents - req.body.amountCents,
          availableCents: wallet.availableCents - req.body.amountCents,
          updatedAt: now,
        });

        sendSuccess(res, transfer, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

