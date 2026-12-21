import { Router } from "express";
import { z } from "zod";
import type { ImmutableAuditLog } from "../auth/audit.js";
import {
  createRateLimiter,
  getActor,
  requireAuth,
  requireMfa,
  requireRecentReauth,
} from "../auth/auth.middleware.js";
import type { AuthStore } from "../auth/auth.store.js";
import { hasPermission } from "../auth/roles.js";
import {
  ALLOWED_AI_TOOLS,
  detectPromptInjection,
  isDataSourceAuthorized,
  redactPiiAndSecrets,
  sanitizeAiOutputText,
  sanitizeRetrievedContext,
} from "./guardrails.js";
import type { AiApprovalQueue } from "./human-approval.js";

const secureAssistSchema = z.object({
  prompt: z.string().trim().min(2).max(600),
  dataSources: z.array(z.string().trim().min(1)).min(1).max(5),
  retrievedSnippets: z.array(z.string().max(1000)).max(5).optional().default([]),
  mockModelOutput: z.string().max(1500).optional(),
});

const toolExecuteSchema = z.object({
  toolName: z.string().trim().min(1).max(80),
  args: z.record(z.unknown()).default({}),
  reason: z.string().trim().min(5).max(300),
  agentName: z.string().trim().min(2).max(60).default("fincore-agent-v1"),
});

const approvalDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(300).optional(),
});

export function createAiSecurityRouter(params: {
  store: AuthStore;
  auditLog: ImmutableAuditLog;
  approvalQueue: AiApprovalQueue;
  jwtSecret: string;
  reauthMaxAgeSeconds?: number;
  aiRateLimitMax?: number;
}): Router {
  const {
    store,
    auditLog,
    approvalQueue,
    jwtSecret,
    reauthMaxAgeSeconds = 300,
    aiRateLimitMax = 20,
  } = params;

  const router = Router();
  const aiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: aiRateLimitMax,
    keyPrefix: "ai",
  });

  const corr = (res: { locals: Record<string, unknown> }) =>
    String(res.locals.correlationId ?? "");

  router.post(
    "/secure-assist",
    requireAuth(store, jwtSecret),
    requireMfa(),
    aiLimiter,
    (req, res) => {
      const parsed = secureAssistSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid AI request payload.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const actor = getActor(res);

      // 1. Direct prompt injection / data exfiltration check
      const injectionCheck = detectPromptInjection(parsed.data.prompt);
      if (injectionCheck.blocked) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AI_PROMPT_BLOCKED",
          targetType: "ai_prompt",
          targetId: "secure-assist",
          correlationId: corr(res),
          metadata: { reason: injectionCheck.reason },
        });
        res.status(400).json({
          error: {
            code: "PROMPT_INJECTION_BLOCKED",
            message: "Your request was blocked by AI safety guardrails.",
            correlationId: corr(res),
          },
        });
        return;
      }

      // 2. Explicit data source allowlist + RBAC enforcement
      const unauthorizedSources: string[] = [];
      for (const source of parsed.data.dataSources) {
        const authCheck = isDataSourceAuthorized(actor.role, source);
        if (!authCheck.allowed) {
          unauthorizedSources.push(source);
        }
      }
      if (unauthorizedSources.length > 0) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AUTHZ_DENIED",
          targetType: "ai_data_source",
          targetId: unauthorizedSources.join(","),
          correlationId: corr(res),
        });
        res.status(403).json({
          error: {
            code: "DATA_SOURCE_FORBIDDEN",
            message: "Requested data source is not permitted for your role.",
            correlationId: corr(res),
          },
        });
        return;
      }

      // 3. PII/secret minimization on prompt
      const minimizedPrompt = redactPiiAndSecrets(parsed.data.prompt);

      // 4. Sanitize retrieved snippets against indirect prompt injection
      let indirectStrippedCount = 0;
      const safeSnippets = parsed.data.retrievedSnippets.map((snippet) => {
        const cleaned = sanitizeRetrievedContext(redactPiiAndSecrets(snippet));
        indirectStrippedCount += cleaned.strippedCount;
        return cleaned.sanitized;
      });

      // 5. Render-safe output sanitization (XSS / unsafe URI defense)
      const rawOutput =
        parsed.data.mockModelOutput ??
        `Grounded summary for tenant ${actor.tenantId} (role=${actor.role}): "${minimizedPrompt}" using [${parsed.data.dataSources.join(", ")}].`;
      const safeOutput = sanitizeAiOutputText(redactPiiAndSecrets(rawOutput));

      res.status(200).json({
        data: {
          response: safeOutput,
          redactedPromptPreview: minimizedPrompt,
          sanitizedSnippetCount: safeSnippets.length,
          indirectInstructionsStripped: indirectStrippedCount,
          authorizedSources: parsed.data.dataSources,
          tenantId: actor.tenantId,
        },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.post(
    "/tools/execute",
    requireAuth(store, jwtSecret),
    requireMfa(),
    aiLimiter,
    (req, res) => {
      const parsed = toolExecuteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid tool execution request.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const actor = getActor(res);
      const tool = ALLOWED_AI_TOOLS[parsed.data.toolName];
      if (!tool) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AI_TOOL_DENIED",
          targetType: "ai_tool",
          targetId: parsed.data.toolName,
          correlationId: corr(res),
          metadata: { reason: "NOT_ALLOWLISTED" },
        });
        res.status(403).json({
          error: {
            code: "TOOL_NOT_ALLOWED",
            message: "Requested tool is not on the explicit allowlist.",
            correlationId: corr(res),
          },
        });
        return;
      }

      if (!hasPermission(actor.role, tool.requiredPermission)) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AI_TOOL_DENIED",
          targetType: "ai_tool",
          targetId: tool.name,
          correlationId: corr(res),
          metadata: { requiredPermission: tool.requiredPermission },
        });
        res.status(403).json({
          error: {
            code: "FORBIDDEN",
            message: "Your role cannot invoke this AI tool.",
            correlationId: corr(res),
          },
        });
        return;
      }

      // Consequential / irreversible actions require explicit human confirmation!
      if (tool.requiresHumanApproval) {
        const proposal = approvalQueue.propose({
          tenantId: actor.tenantId,
          agentName: parsed.data.agentName,
          toolName: tool.name,
          proposedArgs: parsed.data.args,
          proposedReason: redactPiiAndSecrets(parsed.data.reason),
          requestedByUserId: actor.userId,
          requestedByRole: actor.role,
        });
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AI_ACTION_PROPOSED",
          targetType: "ai_proposal",
          targetId: proposal.id,
          correlationId: corr(res),
          metadata: {
            agentName: proposal.agentName,
            toolName: proposal.toolName,
            proposedArgs: proposal.proposedArgs,
          },
        });
        res.status(202).json({
          data: {
            status: "pending_human_approval",
            proposal,
          },
          meta: { correlationId: corr(res), simulated: true },
        });
        return;
      }

      // Read-only allowlisted tool executes directly
      res.status(200).json({
        data: {
          status: "executed",
          toolName: tool.name,
          readOnly: true,
          result: {
            tenantId: actor.tenantId,
            userId: actor.userId,
            simulatedNote: `Read-only tool ${tool.name} completed safely.`,
          },
        },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.get(
    "/approvals",
    requireAuth(store, jwtSecret),
    requireMfa(),
    (_req, res) => {
      const actor = getActor(res);
      res.status(200).json({
        data: approvalQueue.listByTenant(actor.tenantId),
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.post(
    "/approvals/:id/decision",
    requireAuth(store, jwtSecret),
    requireMfa(),
    requireRecentReauth(reauthMaxAgeSeconds),
    (req, res) => {
      const parsed = approvalDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Valid approval decision ('approved' or 'rejected') is required.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const actor = getActor(res);
      const existing = approvalQueue.getById(req.params.id);
      if (!existing || existing.tenantId !== actor.tenantId) {
        res.status(404).json({
          error: {
            code: "NOT_FOUND",
            message: "AI action proposal not found in your tenant.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const tool = ALLOWED_AI_TOOLS[existing.toolName];
      if (!tool || !hasPermission(actor.role, tool.requiredPermission)) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AUTHZ_DENIED",
          targetType: "ai_proposal",
          targetId: existing.id,
          correlationId: corr(res),
          metadata: { toolName: existing.toolName },
        });
        res.status(403).json({
          error: {
            code: "FORBIDDEN",
            message: "You are not authorized to approve this proposed action.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const decided = approvalQueue.decide({
        id: existing.id,
        tenantId: actor.tenantId,
        decision: parsed.data.decision,
        decidedByUserId: actor.userId,
        decidedByRole: actor.role,
        decisionNote: parsed.data.note,
      });

      if (!decided.ok) {
        res.status(409).json({
          error: {
            code: "ALREADY_DECIDED",
            message: "Proposal has already been decided.",
            correlationId: corr(res),
          },
        });
        return;
      }

      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action:
          parsed.data.decision === "approved"
            ? "AI_ACTION_APPROVED"
            : "AI_ACTION_REJECTED",
        targetType: "ai_proposal",
        targetId: decided.proposal.id,
        correlationId: corr(res),
        metadata: {
          agentName: decided.proposal.agentName,
          toolName: decided.proposal.toolName,
          proposedArgs: decided.proposal.proposedArgs,
          approvedByUserId: actor.userId,
          approvedByRole: actor.role,
          note: parsed.data.note,
        },
      });

      res.status(200).json({
        data: decided.proposal,
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  return router;
}

