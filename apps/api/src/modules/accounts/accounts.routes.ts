import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Errors } from "../../lib/errors.js";
import { paginate, paginationQuerySchema } from "../../lib/pagination.js";
import { sendSuccess } from "../../lib/response.js";
import { getAuthContext } from "../../middleware/auth-context.js";
import { validateBody, validateQuery } from "../../middleware/validate.js";
import type { FinCoreRepository } from "../../repositories/fincore.repository.js";

const listQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["active", "restricted", "closed"]).optional(),
  type: z.enum(["personal", "business"]).optional(),
});

const createAccountSchema = z.object({
  holderName: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  type: z.enum(["personal", "business"]).default("personal"),
});

const updateAccountSchema = z.object({
  holderName: z.string().trim().min(2).max(80).optional(),
  status: z.enum(["active", "restricted", "closed"]).optional(),
});

export function createAccountsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const list = await repo.listAccounts({ status: q.status, type: q.type });
      const { items, pagination } = paginate(list, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const account = await repo.getAccountById(req.params.id);
      if (!account) throw Errors.notFound("Account not found.");
      sendSuccess(res, account);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", validateBody(createAccountSchema), async (req, res, next) => {
    try {
      const auth = getAuthContext(res);
      const now = new Date().toISOString();
      const account = await repo.createAccount({
        id: `acc_${randomUUID().slice(0, 8)}`,
        ownerId: auth.userId,
        holderName: req.body.holderName,
        email: req.body.email,
        type: req.body.type,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      sendSuccess(res, account, 201);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", validateBody(updateAccountSchema), async (req, res, next) => {
    try {
      const updated = await repo.updateAccount(req.params.id, {
        ...req.body,
        updatedAt: new Date().toISOString(),
      });
      if (!updated) throw Errors.notFound("Account not found.");
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

