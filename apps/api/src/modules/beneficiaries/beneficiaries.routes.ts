import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  accountId: z.string().trim().min(1).optional(),
  currency: z.enum(["USD", "EUR", "GBP"]).optional(),
});

const createBeneficiarySchema = z.object({
  accountId: z.string().trim().min(1),
  name: z.string().trim().min(2).max(80),
  institution: z.string().trim().min(2).max(80),
  accountLast4: z.string().trim().regex(/^\d{4}$/, "Provide exactly 4 digits."),
  currency: z.enum(["USD", "EUR", "GBP"]),
});

export function createBeneficiariesRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listBeneficiaries({
        accountId: q.accountId,
        currency: q.currency,
      });
      const { items, pagination } = paginate(list, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const ben = await repo.getBeneficiaryById(req.params.id);
      if (!ben) throw Errors.notFound("Beneficiary not found.");
      sendSuccess(res, ben);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createBeneficiarySchema),
    async (req, res, next) => {
      try {
        const account = await repo.getAccountById(req.body.accountId);
        if (!account) throw Errors.notFound("Referenced account not found.");
        const ben = await repo.createBeneficiary({
          id: `ben_${randomUUID().slice(0, 8)}`,
          accountId: account.id,
          name: req.body.name,
          institution: req.body.institution,
          accountMask: `•••• ${req.body.accountLast4}`,
          currency: req.body.currency,
          verified: false,
          createdAt: new Date().toISOString(),
        });
        sendSuccess(res, ben, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete("/:id", async (req, res, next) => {
    try {
      const deleted = await repo.deleteBeneficiary(req.params.id);
      if (!deleted) throw Errors.notFound("Beneficiary not found.");
      sendSuccess(res, { id: req.params.id, deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

