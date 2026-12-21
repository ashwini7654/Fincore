import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("Assessment 08 — MCP-style Allowlisted Tool Registry", () => {
  it("lists all 5 allowlisted FinCore MCP tools with read/write metadata", async () => {
    const app = createApp();
    const res = await request(app).get("/api/v1/mcp/tools");
    expect(res.status).toBe(200);
    const names = res.body.data.map((t: { name: string }) => t.name);
    expect(names).toEqual([
      "get_wallet_balance",
      "list_recent_transactions",
      "get_payment_status",
      "draft_dispute_note",
      "send_notification_draft",
    ]);
  });

  it("executes read-only tools, validates input schemas, and blocks non-allowlisted tools", async () => {
    const app = createApp();

    const ok = await request(app)
      .post("/api/v1/mcp/call")
      .set("X-User-Role", "customer")
      .set("X-Correlation-Id", "corr-mcp-001")
      .send({
        toolName: "get_wallet_balance",
        args: { walletId: "wal_usd_01" },
      });
    expect(ok.status).toBe(200);
    expect(ok.body.data.simulatedBalance).toBe("12450.75");
    expect(ok.body.meta.readOnly).toBe(true);

    // Invalid tool arguments
    const badArgs = await request(app)
      .post("/api/v1/mcp/call")
      .send({
        toolName: "list_recent_transactions",
        args: { walletId: "wal_usd_01", limit: 999 },
      });
    expect(badArgs.status).toBe(400);
    expect(badArgs.body.error.code).toBe("TOOL_INPUT_INVALID");

    // Non-allowlisted tool blocked
    const blocked = await request(app)
      .post("/api/v1/mcp/call")
      .send({
        toolName: "exec_shell_command",
        args: { cmd: "ls" },
      });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("TOOL_NOT_ALLOWLISTED");
  });

  it("enforces RBAC and human confirmation gate for consequential write tools", async () => {
    const app = createApp();

    // Customer denied ops-only tool
    const custDenied = await request(app)
      .post("/api/v1/mcp/call")
      .set("X-User-Role", "customer")
      .send({
        toolName: "send_notification_draft",
        args: {
          channel: "email",
          recipient: "ops@example.com",
          templateId: "alert",
          subject: "Notice",
          body: "Check status",
        },
        humanConfirmed: true,
      });
    expect(custDenied.status).toBe(403);

    // Ops without human confirmation -> 202 approval required
    const needsConfirm = await request(app)
      .post("/api/v1/mcp/call")
      .set("X-User-Role", "ops_analyst")
      .send({
        toolName: "send_notification_draft",
        args: {
          channel: "email",
          recipient: "ops@example.com",
          templateId: "alert",
          subject: "Notice",
          body: "Check status",
        },
        humanConfirmed: false,
      });
    expect(needsConfirm.status).toBe(202);
    expect(needsConfirm.body.error.code).toBe("HUMAN_CONFIRMATION_REQUIRED");

    // Ops WITH human confirmation -> executes & masks recipient
    const confirmed = await request(app)
      .post("/api/v1/mcp/call")
      .set("X-User-Role", "ops_analyst")
      .send({
        toolName: "send_notification_draft",
        args: {
          channel: "email",
          recipient: "ops.lead@example.com",
          templateId: "alert",
          subject: "Notice",
          body: "Check status",
        },
        humanConfirmed: true,
      });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe("delivered");
    expect(confirmed.body.data.recipientMasked).not.toContain("ops.lead");

    // Tool logs visible to ops, denied to customer
    expect(
      (await request(app).get("/api/v1/mcp/logs").set("X-User-Role", "customer")).status
    ).toBe(403);
    const logs = await request(app).get("/api/v1/mcp/logs").set("X-User-Role", "ops_analyst");
    expect(logs.status).toBe(200);
    expect(logs.body.data.length).toBe(3);
  });
});

