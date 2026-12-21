import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  transferId: z.string().trim().min(1).optional(),
  walletId: z.string().trim().min(1).optional(),
});

const createReversalSchema = z.object({
  transferId: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(200),
});

export function createReversalsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listReversals({
        transferId: q.transferId,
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
      const rev = await repo.getReversalById(req.params.id);
      if (!rev) throw Errors.notFound("Reversal not found.");
      sendSuccess(res, rev);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createReversalSchema),
    async (req, res, next) => {
      try {
        const transfer = await repo.getTransferById(req.body.transferId);
        if (!transfer) throw Errors.notFound("Transfer not found.");
        if (transfer.status !== "completed") {
          throw Errors.conflict(
            `Transfer in "${transfer.status}" state cannot be reversed.`,
            "INVALID_STATE_TRANSITION"
          );
        }

        const existingReversal = await repo.getReversalByTransferId(transfer.id);
        if (existingReversal) {
          throw Errors.conflict(
            "Transfer has already been reversed.",
            "ALREADY_REVERSED"
          );
        }

        const wallet = await repo.getWalletById(transfer.sourceWalletId);
        if (!wallet) throw Errors.notFound("Source wallet not found.");

        const now = new Date().toISOString();
        const reversal = await repo.createReversal({
          id: `rev_${randomUUID().slice(0, 8)}`,
          transferId: transfer.id,
          walletId: wallet.id,
          amountCents: transfer.amountCents,
          currency: transfer.currency,
          reason: req.body.reason,
          status: "completed",
          createdAt: now,
        });

        await repo.updateTransfer(transfer.id, {
          status: "reversed",
          updatedAt: now,
        });
        await repo.updateWallet(wallet.id, {
          balanceCents: wallet.balanceCents + transfer.amountCents,
          availableCents: wallet.availableCents + transfer.amountCents,
          updatedAt: now,
        });

        sendSuccess(res, reversal, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

