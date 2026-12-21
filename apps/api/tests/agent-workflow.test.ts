import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { TransferReviewWorkflowOrchestrator } from "../src/agent/transfer-workflow.js";
import { TransferConsistencyEngine } from "../src/transfers/consistency-engine.js";

describe("Assessment 07 — Bounded Stateful Agentic Workflow", () => {
  it("auto-completes low-value low-risk transfer across explicit state nodes", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/api/v1/agent/transfer-review/start")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "75.00",
        currency: "USD",
        description: "Routine lunch split",
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("completed");
    expect(res.body.data.currentNode).toBe("complete");
    expect(res.body.data.executedTransferId).toBeTruthy();
    expect(res.body.data.trace.map((t: { node: string }) => t.node)).toEqual([
      "validate_request",
      "inspect_balance",
      "assess_risk",
      "execute_transfer",
    ]);
  });

  it("checkpoints at human approval gate for high-value transfer, resumes idempotently, and blocks unauthorized approver", async () => {
    const engine = new TransferConsistencyEngine(true);
    const orchestrator = new TransferReviewWorkflowOrchestrator(engine);
    const app = createApp({ engine, orchestrator });

    const start = await request(app)
      .post("/api/v1/agent/transfer-review/start")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "1200.00",
        currency: "USD",
        description: "Quarterly equipment payout",
      });
    expect(start.status).toBe(202);
    expect(start.body.data.status).toBe("awaiting_approval");
    expect(start.body.data.requiresApproval).toBe(true);
    const wfId = start.body.data.workflowId as string;

    // Customer cannot approve own high-value workflow
    const custTry = await request(app)
      .post(`/api/v1/agent/transfer-review/${wfId}/resume`)
      .set("X-User-Role", "customer")
      .send({ decision: "approved" });
    expect(custTry.status).toBe(403);

    // Finance admin approves -> executes atomically ONCE
    const approve1 = await request(app)
      .post(`/api/v1/agent/transfer-review/${wfId}/resume`)
      .set("X-User-Role", "finance_admin")
      .send({ decision: "approved", note: "Invoice verified." });
    expect(approve1.status).toBe(200);
    expect(approve1.body.data.status).toBe("completed");
    const firstTransferId = approve1.body.data.executedTransferId;

    // Retrying resume is completely idempotent (does NOT double debit!)
    const approveRetry = await request(app)
      .post(`/api/v1/agent/transfer-review/${wfId}/resume`)
      .set("X-User-Role", "finance_admin")
      .send({ decision: "approved" });
    expect(approveRetry.status).toBe(200);
    expect(approveRetry.body.data.executedTransferId).toBe(firstTransferId);
    const src = engine.listWallets("tenant_alpha").find((w) => w.id === "wal_alpha_01")!;
    expect(src.balance).toBe("1300.0000"); // 2500 - 1200 exactly ONCE
  });

  it("escalates rejected approvals and fails cleanly on insufficient funds or maxSteps limit", async () => {
    const engine = new TransferConsistencyEngine(true);
    const app = createApp({ engine });

    // Rejection escalates cleanly
    const start = await request(app)
      .post("/api/v1/agent/transfer-review/start")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "1100.00",
        currency: "USD",
        description: "Urgent vendor payment",
      });
    const wfId = start.body.data.workflowId as string;

    const rejected = await request(app)
      .post(`/api/v1/agent/transfer-review/${wfId}/resume`)
      .set("X-User-Role", "ops_analyst")
      .send({ decision: "rejected", note: "Awaiting receipt." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe("escalated");
    expect(rejected.body.data.executedTransferId).toBeUndefined();

    // Insufficient funds fails safely
    const insuff = await request(app)
      .post("/api/v1/agent/transfer-review/start")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "9999.00",
        currency: "USD",
        description: "Over balance workflow",
      });
    expect(insuff.status).toBe(422);
    expect(insuff.body.data.status).toBe("failed");
    expect(insuff.body.data.errorCode).toBe("INSUFFICIENT_FUNDS");

    // Bounded iteration limit (`maxSteps=2`) escalates instead of looping
    const bounded = new TransferReviewWorkflowOrchestrator(engine, 2);
    const stopped = await bounded.start({
      tenantId: "tenant_alpha",
      actorId: "u1",
      actorRole: "customer",
      correlationId: "corr-max",
      sourceWalletId: "wal_alpha_01",
      destinationWalletId: "wal_alpha_02",
      amount: "10.00",
      currency: "USD",
      description: "Max step check",
    });
    expect(stopped.status).toBe("escalated");
    expect(stopped.errorCode).toBe("MAX_STEPS_EXCEEDED");
  });
});

