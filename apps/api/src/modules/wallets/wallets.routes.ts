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
  accountId: z.string().trim().min(1).optional(),
  currency: z.enum(["USD", "EUR", "GBP"]).optional(),
  status: z.enum(["active", "frozen"]).optional(),
});

const createWalletSchema = z.object({
  accountId: z.string().trim().min(1),
  name: z.string().trim().min(2).max(80),
  currency: z.enum(["USD", "EUR", "GBP"]),
  initialBalanceCents: z.number().int().min(0).max(100_000_000).default(0),
});

const updateWalletStatusSchema = z.object({
  status: z.enum(["active", "frozen"]),
});

export function createWalletsRouter(repo: FinCoreRepository): Router {
  const router = Router();

  router.get("/", validateQuery(listQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as z.infer<typeof listQuerySchema>;
      const wallets = await repo.listWallets({
        accountId: q.accountId,
        currency: q.currency,
        status: q.status,
      });
      const { items, pagination } = paginate(wallets, q.page, q.limit);
      sendSuccess(res, items, 200, pagination);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const wallet = await repo.getWalletById(req.params.id);
      if (!wallet) throw Errors.notFound("Wallet not found.");
      sendSuccess(res, wallet);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", validateBody(createWalletSchema), async (req, res, next) => {
    try {
      const account = await repo.getAccountById(req.body.accountId);
      if (!account) throw Errors.notFound("Referenced account not found.");
      const now = new Date().toISOString();
      const mask = String(Math.floor(1000 + Math.random() * 9000));
      const wallet = await repo.createWallet({
        id: `wal_${req.body.currency.toLowerCase()}_${randomUUID().slice(0, 6)}`,
        accountId: account.id,
        name: req.body.name,
        currency: req.body.currency,
        accountMask: `•••• ${mask}`,
        balanceCents: req.body.initialBalanceCents,
        availableCents: req.body.initialBalanceCents,
        heldCents: 0,
        status: "active",
        isSimulated: true,
        createdAt: now,
        updatedAt: now,
      });
      sendSuccess(res, wallet, 201);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/:id/status",
    requireRoles("ops_analyst", "finance_admin", "platform_admin"),
    validateBody(updateWalletStatusSchema),
    async (req, res, next) => {
      try {
        const updated = await repo.updateWallet(req.params.id, {
          status: req.body.status,
          updatedAt: new Date().toISOString(),
        });
        if (!updated) throw Errors.notFound("Wallet not found.");
        sendSuccess(res, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

