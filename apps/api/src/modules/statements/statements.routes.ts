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
  period: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Period must use YYYY-MM format.")
    .optional(),
});

const generateStatementSchema = z.object({
  walletId: z.string().trim().min(1),
  period: z.string().regex(/^\d{4}-\d{2}$/, "Period must use YYYY-MM format."),
});

export function createStatementsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listStatements({
        walletId: q.walletId,
        period: q.period,
      });
      const { items, pagination } = paginate(list, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const stmt = await repo.getStatementById(req.params.id);
      if (!stmt) throw Errors.notFound("Statement not found.");
      sendSuccess(res, stmt);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/generate",
    validateBody(generateStatementSchema),
    async (req, res, next) => {
      try {
        const wallet = await repo.getWalletById(req.body.walletId);
        if (!wallet) throw Errors.notFound("Wallet not found.");

        const transfers = await repo.listTransfers({ sourceWalletId: wallet.id });
        const periodTransfers = transfers.filter((t) =>
          t.createdAt.startsWith(req.body.period)
        );
        const debits = periodTransfers
          .filter((t) => t.status === "completed" || t.status === "pending")
          .reduce((sum, t) => sum + t.amountCents, 0);
        const credits = periodTransfers
          .filter((t) => t.status === "reversed")
          .reduce((sum, t) => sum + t.amountCents, 0);

        const stmt = await repo.createStatement({
          id: `stmt_${req.body.period.replace("-", "_")}_${randomUUID().slice(0, 6)}`,
          walletId: wallet.id,
          period: req.body.period,
          currency: wallet.currency,
          openingBalanceCents: wallet.balanceCents + debits - credits,
          totalCreditsCents: credits,
          totalDebitsCents: debits,
          closingBalanceCents: wallet.balanceCents,
          entryCount: periodTransfers.length,
          generatedAt: new Date().toISOString(),
        });
        sendSuccess(res, stmt, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

