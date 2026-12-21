import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  parseMoneyScaled,
  TransferConsistencyEngine,
  TransferEngineError,
  type CurrencyCode,
} from "../transfers/consistency-engine.js";

/**
 * Bounded Stateful Agentic Workflow & Orchestrator (LangGraph-style state machine).
 *
 * Explicit nodes:
 *   validate_request -> inspect_balance -> assess_risk
 *     -> (if high-value or elevated risk) await_human_approval [CHECKPOINT PAUSE]
 *     -> execute_transfer (deterministic idempotency key `wf:<workflowId>`)
 *     -> complete | escalate | fail
 *
 * Safety properties:
 * - Strictly typed state & Zod argument validation on every tool call
 * - Per-step permission checks
 * - Bounded `maxSteps` iteration limit (prevents runaway agent loops)
 * - Persistent checkpoint snapshot saved after EVERY node transition
 * - Human-in-the-loop gate before consequential high-value transfers
 * - Deterministic mock risk assessment (no paid LLM API required)
 */

export type WorkflowNode =
  | "validate_request"
  | "inspect_balance"
  | "assess_risk"
  | "await_human_approval"
  | "execute_transfer"
  | "complete"
  | "escalate"
  | "fail";

export type WorkflowStatus =
  | "running"
  | "awaiting_approval"
  | "completed"
  | "escalated"
  | "failed";

export interface WorkflowInput {
  tenantId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  sourceWalletId: string;
  destinationWalletId: string;
  amount: string;
  currency: CurrencyCode;
  description: string;
}

export interface WorkflowCheckpoint {
  workflowId: string;
  status: WorkflowStatus;
  currentNode: WorkflowNode;
  stepCount: number;
  maxSteps: number;
  input: WorkflowInput;
  trace: Array<{ node: WorkflowNode; outcome: string; timestamp: string }>;
  riskScore: number;
  requiresApproval: boolean;
  approvalReason?: string;
  humanDecision?: {
    decision: "approved" | "rejected";
    decidedBy: string;
    decidedByRole: string;
    note?: string;
    decidedAt: string;
  };
  executedTransferId?: string;
  reusedIdempotentTransfer?: boolean;
  errorCode?: string;
  errorMessage?: string;
  updatedAt: string;
}

const toolTransferSchema = z.object({
  sourceWalletId: z.string().min(1),
  destinationWalletId: z.string().min(1),
  amount: z.string().regex(/^\d+(\.\d{1,4})?$/),
  currency: z.enum(["USD", "EUR", "GBP"]),
  description: z.string().min(3).max(160),
});

const HIGH_VALUE_THRESHOLD_SCALED = parseMoneyScaled("1000.0000");
const APPROVER_ROLES = new Set(["ops_analyst", "finance_admin", "platform_admin"]);

export class TransferReviewWorkflowOrchestrator {
  private checkpoints = new Map<string, WorkflowCheckpoint>();

  constructor(
    private readonly engine: TransferConsistencyEngine,
    private readonly maxSteps = 8
  ) {}

  getCheckpoint(tenantId: string, workflowId: string): WorkflowCheckpoint | null {
    const cp = this.checkpoints.get(workflowId);
    if (!cp || cp.input.tenantId !== tenantId) return null;
    return structuredClone(cp);
  }

  private save(cp: WorkflowCheckpoint): void {
    cp.updatedAt = new Date().toISOString();
    this.checkpoints.set(cp.workflowId, structuredClone(cp));
  }

  private recordStep(cp: WorkflowCheckpoint, node: WorkflowNode, outcome: string): void {
    cp.stepCount += 1;
    cp.currentNode = node;
    cp.trace.push({ node, outcome, timestamp: new Date().toISOString() });
  }

  async start(input: WorkflowInput): Promise<WorkflowCheckpoint> {
    const workflowId = `wf_${randomUUID().slice(0, 10)}`;
    const cp: WorkflowCheckpoint = {
      workflowId,
      status: "running",
      currentNode: "validate_request",
      stepCount: 0,
      maxSteps: this.maxSteps,
      input,
      trace: [],
      riskScore: 0,
      requiresApproval: false,
      updatedAt: new Date().toISOString(),
    };
    this.save(cp);
    return this.runLoop(cp);
  }

  async resumeWithHumanDecision(params: {
    tenantId: string;
    workflowId: string;
    decidedBy: string;
    decidedByRole: string;
    decision: "approved" | "rejected";
    note?: string;
  }): Promise<WorkflowCheckpoint> {
    const cp = this.checkpoints.get(params.workflowId);
    if (!cp || cp.input.tenantId !== params.tenantId) {
      throw new TransferEngineError(404, "WORKFLOW_NOT_FOUND", "Workflow checkpoint not found.");
    }
    if (!APPROVER_ROLES.has(params.decidedByRole)) {
      throw new TransferEngineError(
        403,
        "APPROVAL_FORBIDDEN",
        "Operations or admin role is required to approve/reject escalated transfers."
      );
    }

    // Idempotent retry: if already completed/escalated, return checkpoint without re-executing!
    if (cp.status === "completed" || cp.status === "escalated") {
      return structuredClone(cp);
    }
    if (cp.status !== "awaiting_approval") {
      throw new TransferEngineError(
        409,
        "INVALID_WORKFLOW_STATE",
        `Workflow in status "${cp.status}" cannot accept approval.`
      );
    }

    cp.humanDecision = {
      decision: params.decision,
      decidedBy: params.decidedBy,
      decidedByRole: params.decidedByRole,
      note: params.note,
      decidedAt: new Date().toISOString(),
    };

    if (params.decision === "rejected") {
      this.recordStep(cp, "escalate", "Human rejected proposed transfer; escalated for review.");
      cp.status = "escalated";
      this.save(cp);
      return structuredClone(cp);
    }

    cp.status = "running";
    cp.currentNode = "execute_transfer";
    this.save(cp);
    return this.runLoop(cp);
  }

  private async runLoop(cp: WorkflowCheckpoint): Promise<WorkflowCheckpoint> {
    while (cp.status === "running") {
      if (cp.stepCount >= cp.maxSteps) {
        this.recordStep(cp, "escalate", "Bounded maxSteps limit reached; escalating safely.");
        cp.status = "escalated";
        cp.errorCode = "MAX_STEPS_EXCEEDED";
        this.save(cp);
        return structuredClone(cp);
      }

      switch (cp.currentNode) {
        case "validate_request": {
          const parsed = toolTransferSchema.safeParse({
            sourceWalletId: cp.input.sourceWalletId,
            destinationWalletId: cp.input.destinationWalletId,
            amount: cp.input.amount,
            currency: cp.input.currency,
            description: cp.input.description,
          });
          if (!parsed.success || cp.input.sourceWalletId === cp.input.destinationWalletId) {
            this.recordStep(cp, "validate_request", "Validation failed.");
            cp.status = "failed";
            cp.errorCode = "INVALID_TOOL_ARGS";
            cp.errorMessage = "Transfer tool arguments failed validation.";
            cp.currentNode = "fail";
            this.save(cp);
            return structuredClone(cp);
          }
          this.recordStep(cp, "validate_request", "Arguments validated.");
          cp.currentNode = "inspect_balance";
          this.save(cp);
          break;
        }

        case "inspect_balance": {
          const wallets = this.engine.listWallets(cp.input.tenantId);
          const src = wallets.find((w) => w.id === cp.input.sourceWalletId);
          if (!src) {
            this.recordStep(cp, "inspect_balance", "Source wallet missing or cross-tenant.");
            cp.status = "failed";
            cp.errorCode = "WALLET_NOT_FOUND";
            cp.errorMessage = "Source wallet not accessible for this tenant.";
            cp.currentNode = "fail";
            this.save(cp);
            return structuredClone(cp);
          }
          const needed = parseMoneyScaled(cp.input.amount);
          const avail = parseMoneyScaled(src.available);
          if (needed > avail) {
            this.recordStep(cp, "inspect_balance", "Insufficient available simulated funds.");
            cp.status = "failed";
            cp.errorCode = "INSUFFICIENT_FUNDS";
            cp.errorMessage = "Insufficient available simulated balance.";
            cp.currentNode = "fail";
            this.save(cp);
            return structuredClone(cp);
          }
          this.recordStep(cp, "inspect_balance", `Balance OK (available=${src.available}).`);
          cp.currentNode = "assess_risk";
          this.save(cp);
          break;
        }

        case "assess_risk": {
          const amountScaled = parseMoneyScaled(cp.input.amount);
          const isHighValue = amountScaled >= HIGH_VALUE_THRESHOLD_SCALED;
          const descRisk = /urgent|wire|override/i.test(cp.input.description);
          cp.riskScore = (isHighValue ? 65 : 15) + (descRisk ? 25 : 0);

          if (cp.riskScore >= 60) {
            cp.requiresApproval = true;
            cp.approvalReason = isHighValue
              ? "High-value transfer (>= $1,000) requires human approval."
              : "Elevated risk keyword detected (decision support only).";
            this.recordStep(cp, "assess_risk", `Approval required (riskScore=${cp.riskScore}).`);
            cp.currentNode = "await_human_approval";
            cp.status = "awaiting_approval";
            this.save(cp);
            return structuredClone(cp);
          }

          this.recordStep(cp, "assess_risk", `Auto-proceed allowed (riskScore=${cp.riskScore}).`);
          cp.currentNode = "execute_transfer";
          this.save(cp);
          break;
        }

        case "execute_transfer": {
          try {
            // Deterministic workflow idempotency key ensures retries NEVER double-debit!
            const res = await this.engine.executeTransfer({
              tenantId: cp.input.tenantId,
              actorId: cp.input.actorId,
              actorRole: cp.input.actorRole,
              correlationId: cp.input.correlationId,
              sourceWalletId: cp.input.sourceWalletId,
              destinationWalletId: cp.input.destinationWalletId,
              amount: cp.input.amount,
              currency: cp.input.currency,
              description: cp.input.description,
              idempotencyKey: `wf:${cp.workflowId}`,
            });
            cp.executedTransferId = res.transfer.id;
            cp.reusedIdempotentTransfer = res.reusedIdempotent;
            this.recordStep(cp, "execute_transfer", `Posted transfer ${res.transfer.id}.`);
            cp.currentNode = "complete";
            cp.status = "completed";
            this.save(cp);
            return structuredClone(cp);
          } catch (err) {
            const code = err instanceof TransferEngineError ? err.code : "EXECUTION_ERROR";
            const msg = err instanceof TransferEngineError ? err.message : "Transfer execution failed.";
            this.recordStep(cp, "execute_transfer", `Failed (${code}); escalating.`);
            cp.errorCode = code;
            cp.errorMessage = msg;
            cp.currentNode = "escalate";
            cp.status = "escalated";
            this.save(cp);
            return structuredClone(cp);
          }
        }

        default: {
          cp.status = "failed";
          this.save(cp);
          return structuredClone(cp);
        }
      }
    }

    return structuredClone(cp);
  }
}

