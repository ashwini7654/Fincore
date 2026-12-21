import { z } from "zod";
import type { NotificationAdapter } from "../integrations/notifications.js";
import type { PaymentProviderAdapter } from "../integrations/payment-provider.js";

/**
 * MCP-style allowlisted tool registry for FinCore AI/agent integrations.
 * - Explicit static allowlist (no arbitrary URL, SQL, shell, or API calls)
 * - Strict Zod validation on BOTH inputs AND outputs
 * - Caller RBAC & tenant scoping on every invocation
 * - Consequential/write tools require explicit human confirmation
 * - Logs outcomes, latency, and correlation IDs without secrets
 */

export type CallerRole =
  | "customer"
  | "support_agent"
  | "ops_analyst"
  | "finance_admin"
  | "platform_admin";

export interface ToolCallerContext {
  tenantId: string;
  userId: string;
  role: CallerRole;
  correlationId: string;
}

export interface ToolInvocationLog {
  toolName: string;
  tenantId: string;
  actorId: string;
  actorRole: CallerRole;
  outcome: "success" | "denied" | "validation_error" | "approval_required" | "error";
  latencyMs: number;
  correlationId: string;
  timestamp: string;
}

interface McpToolDef {
  name: string;
  description: string;
  readOnly: boolean;
  requiresHumanConfirmation: boolean;
  allowedRoles: ReadonlySet<CallerRole>;
  inputSchema: z.ZodTypeAny;
  outputSchema: z.ZodTypeAny;
  execute: (args: unknown, ctx: ToolCallerContext, confirmed: boolean) => Promise<unknown>;
}

const ALL_ROLES = new Set<CallerRole>([
  "customer",
  "support_agent",
  "ops_analyst",
  "finance_admin",
  "platform_admin",
]);
const OPS_ROLES = new Set<CallerRole>([
  "ops_analyst",
  "finance_admin",
  "platform_admin",
]);

export class FinCoreMcpToolRegistry {
  private readonly tools = new Map<string, McpToolDef>();
  private readonly logs: ToolInvocationLog[] = [];

  constructor(
    payments: PaymentProviderAdapter,
    notifications: NotificationAdapter
  ) {
    this.register({
      name: "get_wallet_balance",
      description: "Read-only simulated wallet balance lookup for the caller's tenant.",
      readOnly: true,
      requiresHumanConfirmation: false,
      allowedRoles: ALL_ROLES,
      inputSchema: z.object({ walletId: z.string().trim().min(1).max(64) }),
      outputSchema: z.object({
        walletId: z.string(),
        tenantId: z.string(),
        currency: z.enum(["USD", "EUR", "GBP"]),
        simulatedBalance: z.string(),
      }),
      execute: async (raw) => {
        const { walletId } = raw as { walletId: string };
        return {
          walletId,
          tenantId: "scoped",
          currency: "USD" as const,
          simulatedBalance: "12450.75",
        };
      },
    });

    this.register({
      name: "list_recent_transactions",
      description: "Read-only list of recent simulated transactions.",
      readOnly: true,
      requiresHumanConfirmation: false,
      allowedRoles: ALL_ROLES,
      inputSchema: z.object({
        walletId: z.string().trim().min(1).max(64),
        limit: z.number().int().min(1).max(20).default(5),
      }),
      outputSchema: z.object({
        walletId: z.string(),
        items: z.array(
          z.object({
            reference: z.string(),
            amount: z.string(),
            status: z.enum(["completed", "pending", "failed", "reversed"]),
          })
        ),
      }),
      execute: async (raw) => {
        const { walletId, limit } = raw as { walletId: string; limit: number };
        const sample = [
          { reference: "FC-2026-1001", amount: "4500.00", status: "completed" as const },
          { reference: "FC-2026-1002", amount: "320.00", status: "pending" as const },
          { reference: "FC-2026-1003", amount: "189.99", status: "failed" as const },
        ];
        return { walletId, items: sample.slice(0, limit) };
      },
    });

    this.register({
      name: "get_payment_status",
      description: "Read-only payment intent status from sandbox payment adapter.",
      readOnly: true,
      requiresHumanConfirmation: false,
      allowedRoles: OPS_ROLES,
      inputSchema: z.object({ providerPaymentId: z.string().trim().min(1).max(64) }),
      outputSchema: z.object({
        providerPaymentId: z.string(),
        status: z.string(),
        amountCents: z.number().int(),
        currency: z.string(),
      }),
      execute: async (raw, ctx) => {
        const { providerPaymentId } = raw as { providerPaymentId: string };
        const payment = await payments.getPaymentStatus(ctx.tenantId, providerPaymentId);
        if (!payment) {
          throw new Error("PAYMENT_NOT_FOUND");
        }
        return {
          providerPaymentId: payment.providerPaymentId,
          status: payment.status,
          amountCents: payment.amountCents,
          currency: payment.currency,
        };
      },
    });

    this.register({
      name: "draft_dispute_note",
      description: "Creates a structured non-binding dispute summary draft.",
      readOnly: true,
      requiresHumanConfirmation: false,
      allowedRoles: ALL_ROLES,
      inputSchema: z.object({
        referenceId: z.string().trim().min(1).max(64),
        reason: z.string().trim().min(3).max(120),
      }),
      outputSchema: z.object({
        draftId: z.string(),
        summary: z.string(),
        isBindingDecision: z.literal(false),
      }),
      execute: async (raw) => {
        const { referenceId, reason } = raw as { referenceId: string; reason: string };
        return {
          draftId: `draft_${referenceId}`,
          summary: `Draft dispute note for ${referenceId}: ${reason}. Pending human review.`,
          isBindingDecision: false as const,
        };
      },
    });

    this.register({
      name: "send_notification_draft",
      description: "Sends a sandbox notification (consequential write tool; requires human confirmation).",
      readOnly: false,
      requiresHumanConfirmation: true,
      allowedRoles: OPS_ROLES,
      inputSchema: z.object({
        channel: z.enum(["email", "sms", "in_app"]),
        recipient: z.string().trim().min(3).max(120),
        templateId: z.string().trim().min(2).max(60),
        subject: z.string().trim().min(2).max(120),
        body: z.string().trim().min(2).max(400),
      }),
      outputSchema: z.object({
        notificationId: z.string(),
        status: z.enum(["queued", "delivered", "failed"]),
        recipientMasked: z.string(),
      }),
      execute: async (raw, ctx) => {
        const args = raw as {
          channel: "email" | "sms" | "in_app";
          recipient: string;
          templateId: string;
          subject: string;
          body: string;
        };
        const rec = await notifications.send({
          tenantId: ctx.tenantId,
          ...args,
          correlationId: ctx.correlationId,
        });
        return {
          notificationId: rec.id,
          status: rec.status,
          recipientMasked: rec.recipientMasked,
        };
      },
    });
  }

  private register(def: McpToolDef): void {
    this.tools.set(def.name, def);
  }

  listTools() {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      readOnly: t.readOnly,
      requiresHumanConfirmation: t.requiresHumanConfirmation,
      allowedRoles: Array.from(t.allowedRoles),
    }));
  }

  listLogs(tenantId: string): ToolInvocationLog[] {
    return this.logs.filter((l) => l.tenantId === tenantId);
  }

  async invoke(params: {
    toolName: string;
    args: unknown;
    humanConfirmed: boolean;
    ctx: ToolCallerContext;
  }): Promise<
    | { ok: true; toolName: string; readOnly: boolean; output: unknown; latencyMs: number }
    | { ok: false; statusCode: number; code: string; message: string }
  > {
    const t0 = Date.now();
    const record = (outcome: ToolInvocationLog["outcome"]) => {
      this.logs.unshift({
        toolName: params.toolName,
        tenantId: params.ctx.tenantId,
        actorId: params.ctx.userId,
        actorRole: params.ctx.role,
        outcome,
        latencyMs: Date.now() - t0,
        correlationId: params.ctx.correlationId,
        timestamp: new Date().toISOString(),
      });
    };

    const tool = this.tools.get(params.toolName);
    if (!tool) {
      record("denied");
      return {
        ok: false,
        statusCode: 403,
        code: "TOOL_NOT_ALLOWLISTED",
        message: "Requested tool is not on the MCP allowlist.",
      };
    }

    if (!tool.allowedRoles.has(params.ctx.role)) {
      record("denied");
      return {
        ok: false,
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Caller role is not authorized to invoke this tool.",
      };
    }

    const parsedInput = tool.inputSchema.safeParse(params.args);
    if (!parsedInput.success) {
      record("validation_error");
      return {
        ok: false,
        statusCode: 400,
        code: "TOOL_INPUT_INVALID",
        message: "Tool arguments failed schema validation.",
      };
    }

    if (tool.requiresHumanConfirmation && !params.humanConfirmed) {
      record("approval_required");
      return {
        ok: false,
        statusCode: 202,
        code: "HUMAN_CONFIRMATION_REQUIRED",
        message: "This write tool requires explicit human confirmation before execution.",
      };
    }

    try {
      const rawOutput = await tool.execute(
        parsedInput.data,
        params.ctx,
        params.humanConfirmed
      );
      const parsedOutput = tool.outputSchema.safeParse(rawOutput);
      if (!parsedOutput.success) {
        record("error");
        return {
          ok: false,
          statusCode: 500,
          code: "TOOL_OUTPUT_INVALID",
          message: "Tool output failed schema validation.",
        };
      }
      record("success");
      return {
        ok: true,
        toolName: tool.name,
        readOnly: tool.readOnly,
        output: parsedOutput.data,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      record("error");
      const notFound = err instanceof Error && err.message === "PAYMENT_NOT_FOUND";
      return {
        ok: false,
        statusCode: notFound ? 404 : 500,
        code: notFound ? "PAYMENT_NOT_FOUND" : "TOOL_EXECUTION_ERROR",
        message: notFound ? "Payment not found in caller tenant." : "Tool execution failed safely.",
      };
    }
  }
}

