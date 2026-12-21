import { Router } from "express";
import { z } from "zod";
import type { CallerRole, FinCoreMcpToolRegistry } from "./tool-registry.js";

const VALID_ROLES = new Set<CallerRole>([
  "customer",
  "support_agent",
  "ops_analyst",
  "finance_admin",
  "platform_admin",
]);

const callSchema = z.object({
  toolName: z.string().trim().min(1).max(80),
  args: z.record(z.unknown()).default({}),
  humanConfirmed: z.boolean().optional().default(false),
});

export function createMcpRouter(registry: FinCoreMcpToolRegistry): Router {
  const router = Router();

  const ctx = (req: { header: (name: string) => string | undefined }, res: { locals: Record<string, unknown> }) => {
    const rawRole = (req.header("x-user-role")?.trim() || "customer").toLowerCase();
    const role: CallerRole = VALID_ROLES.has(rawRole as CallerRole)
      ? (rawRole as CallerRole)
      : "customer";
    return {
      tenantId: req.header("x-tenant-id")?.trim() || "tenant_alpha",
      userId: req.header("x-user-id")?.trim() || "usr_demo_01",
      role,
      correlationId: String(res.locals.correlationId ?? "corr-mcp"),
    };
  };

  router.get("/tools", (_req, res) => {
    res.status(200).json({ data: registry.listTools() });
  });

  router.post("/call", async (req, res) => {
    const parsed = callSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid MCP tool call payload." },
      });
      return;
    }

    const caller = ctx(req, res);
    const result = await registry.invoke({
      toolName: parsed.data.toolName,
      args: parsed.data.args,
      humanConfirmed: parsed.data.humanConfirmed,
      ctx: caller,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({
        error: { code: result.code, message: result.message, correlationId: caller.correlationId },
      });
      return;
    }

    res.status(200).json({
      data: result.output,
      meta: {
        toolName: result.toolName,
        readOnly: result.readOnly,
        latencyMs: result.latencyMs,
        correlationId: caller.correlationId,
      },
    });
  });

  router.get("/logs", (req, res) => {
    const caller = ctx(req, res);
    if (!["ops_analyst", "finance_admin", "platform_admin"].includes(caller.role)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Operations role required to view tool logs." },
      });
      return;
    }
    res.status(200).json({ data: registry.listLogs(caller.tenantId) });
  });

  return router;
}

