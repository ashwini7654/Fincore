import { Router } from "express";
import { z } from "zod";
import {
  TransferConsistencyEngine,
  TransferEngineError,
} from "./consistency-engine.js";

const createTransferSchema = z.object({
  sourceWalletId: z.string().trim().min(1),
  destinationWalletId: z.string().trim().min(1),
  amount: z.string().trim().regex(/^\d+(\.\d{1,4})?$/, "Invalid decimal money string."),
  currency: z.enum(["USD", "EUR", "GBP"]),
  description: z.string().trim().min(3).max(160),
  idempotencyKey: z.string().trim().min(4).max(100).optional(),
  simulateAuditFailure: z.boolean().optional(),
});

const reverseSchema = z.object({
  reason: z.string().trim().min(3).max(200),
});

const OPS_ROLES = new Set(["ops_analyst", "finance_admin", "platform_admin"]);

export function createConsistencyTransfersRouter(
  engine: TransferConsistencyEngine
): Router {
  const router = Router();

  const ctx = (req: { header: (name: string) => string | undefined }, res: { locals: Record<string, unknown> }) => ({
    tenantId: req.header("x-tenant-id")?.trim() || "tenant_alpha",
    actorId: req.header("x-user-id")?.trim() || "usr_alpha_01",
    actorRole: (req.header("x-user-role")?.trim() || "customer").toLowerCase(),
    correlationId: String(res.locals.correlationId ?? "corr-missing"),
  });

  router.get("/wallets", (req, res) => {
    const { tenantId } = ctx(req, res);
    res.status(200).json({
      data: engine.listWallets(tenantId),
      meta: { ledgerInvariant: engine.getLedgerSumBalance(), simulated: true },
    });
  });

  router.get("/transfers/:id", (req, res) => {
    const { tenantId } = ctx(req, res);
    const found = engine.getTransfer(tenantId, req.params.id);
    if (!found) {
      res.status(404).json({
        error: { code: "TRANSFER_NOT_FOUND", message: "Transfer not found." },
      });
      return;
    }
    res.status(200).json({ data: found });
  });

  router.post("/transfers", async (req, res) => {
    const parsed = createTransferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid transfer payload.",
          details: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        },
      });
      return;
    }

    const { tenantId, actorId, actorRole, correlationId } = ctx(req, res);
    const idempotencyKey =
      req.header("idempotency-key")?.trim() || parsed.data.idempotencyKey;

    try {
      const result = await engine.executeTransfer({
        tenantId,
        actorId,
        actorRole,
        correlationId,
        ...parsed.data,
        idempotencyKey,
      });
      res.status(result.reusedIdempotent ? 200 : 201).json({
        data: result.transfer,
        entries: result.entries,
        meta: {
          reusedIdempotent: result.reusedIdempotent,
          correlationId,
          ledgerInvariant: engine.getLedgerSumBalance(),
        },
      });
    } catch (err) {
      if (err instanceof TransferEngineError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message, correlationId },
        });
        return;
      }
      res.status(500).json({
        error: { code: "INTERNAL_SERVER_ERROR", message: "Transfer failed safely.", correlationId },
      });
    }
  });

  router.post("/transfers/:id/reverse", async (req, res) => {
    const { tenantId, actorId, actorRole, correlationId } = ctx(req, res);
    if (!OPS_ROLES.has(actorRole)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Operations role required for reversals.", correlationId },
      });
      return;
    }
    const parsed = reverseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Reversal reason is required.", correlationId },
      });
      return;
    }
    try {
      const rev = await engine.reverseTransfer({
        tenantId,
        transferId: req.params.id,
        actorId,
        actorRole,
        correlationId,
        reason: parsed.data.reason,
      });
      res.status(201).json({
        data: rev.transfer,
        entries: rev.entries,
        meta: { correlationId, ledgerInvariant: engine.getLedgerSumBalance() },
      });
    } catch (err) {
      if (err instanceof TransferEngineError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message, correlationId },
        });
        return;
      }
      res.status(500).json({
        error: { code: "INTERNAL_SERVER_ERROR", message: "Reversal failed safely.", correlationId },
      });
    }
  });

  router.get("/audit-logs", (req, res) => {
    const { tenantId, actorRole, correlationId } = ctx(req, res);
    if (!OPS_ROLES.has(actorRole)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Operations role required.", correlationId },
      });
      return;
    }
    res.status(200).json({ data: engine.listAuditLogs(tenantId) });
  });

  return router;
}

