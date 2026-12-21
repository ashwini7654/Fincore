import { Router } from "express";
import { z } from "zod";
import { TransferEngineError } from "../transfers/consistency-engine.js";
import { TransferReviewWorkflowOrchestrator } from "./transfer-workflow.js";

const startSchema = z.object({
  sourceWalletId: z.string().trim().min(1),
  destinationWalletId: z.string().trim().min(1),
  amount: z.string().trim().regex(/^\d+(\.\d{1,4})?$/),
  currency: z.enum(["USD", "EUR", "GBP"]),
  description: z.string().trim().min(3).max(160),
});

const resumeSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(300).optional(),
});

export function createAgentWorkflowRouter(
  orchestrator: TransferReviewWorkflowOrchestrator
): Router {
  const router = Router();

  const ctx = (req: { header: (name: string) => string | undefined }, res: { locals: Record<string, unknown> }) => ({
    tenantId: req.header("x-tenant-id")?.trim() || "tenant_alpha",
    actorId: req.header("x-user-id")?.trim() || "usr_alpha_01",
    actorRole: (req.header("x-user-role")?.trim() || "customer").toLowerCase(),
    correlationId: String(res.locals.correlationId ?? "corr-wf"),
  });

  router.post("/transfer-review/start", async (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid workflow input." },
      });
      return;
    }
    const checkpoint = await orchestrator.start({
      ...ctx(req, res),
      ...parsed.data,
    });
    const code =
      checkpoint.status === "awaiting_approval"
        ? 202
        : checkpoint.status === "completed"
          ? 201
          : 422;
    res.status(code).json({ data: checkpoint });
  });

  router.get("/transfer-review/:workflowId", (req, res) => {
    const { tenantId } = ctx(req, res);
    const cp = orchestrator.getCheckpoint(tenantId, req.params.workflowId);
    if (!cp) {
      res.status(404).json({
        error: { code: "WORKFLOW_NOT_FOUND", message: "Workflow not found." },
      });
      return;
    }
    res.status(200).json({ data: cp });
  });

  router.post("/transfer-review/:workflowId/resume", async (req, res) => {
    const parsed = resumeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Valid decision required." },
      });
      return;
    }
    const { tenantId, actorId, actorRole } = ctx(req, res);
    try {
      const cp = await orchestrator.resumeWithHumanDecision({
        tenantId,
        workflowId: req.params.workflowId,
        decidedBy: actorId,
        decidedByRole: actorRole,
        decision: parsed.data.decision,
        note: parsed.data.note,
      });
      res.status(200).json({ data: cp });
    } catch (err) {
      if (err instanceof TransferEngineError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(500).json({
        error: { code: "INTERNAL_SERVER_ERROR", message: "Workflow resume failed." },
      });
    }
  });

  return router;
}

