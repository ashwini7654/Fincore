import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { TransferConsistencyEngine } from "../src/transfers/consistency-engine.js";
import { canTransitionTransfer } from "../src/transfers/state-machine.js";

describe("Assessment 07 — Transfer Consistency Engine", () => {
  it("enforces explicit state transitions", () => {
    expect(canTransitionTransfer("initiated", "pending")).toBe(true);
    expect(canTransitionTransfer("pending", "posted")).toBe(true);
    expect(canTransitionTransfer("posted", "reversed")).toBe(true);
    expect(canTransitionTransfer("failed", "posted")).toBe(false);
    expect(canTransitionTransfer("reversed", "posted")).toBe(false);
  });

  it("posts atomic double-entry transfer and handles idempotency replay + payload conflict", async () => {
    const app = createApp();
    const first = await request(app)
      .post("/api/v1/consistency/transfers")
      .set("Idempotency-Key", "idem-c-001")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "125.5000",
        currency: "USD",
        description: "Atomic test transfer",
      });
    expect(first.status).toBe(201);
    expect(first.body.data.state).toBe("posted");
    expect(first.body.data.stateHistory).toEqual(["initiated", "pending", "posted"]);
    expect(first.body.meta.ledgerInvariant.balanced).toBe(true);

    // Same key + same payload replays safely (no double debit!)
    const replay = await request(app)
      .post("/api/v1/consistency/transfers")
      .set("Idempotency-Key", "idem-c-001")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "125.5000",
        currency: "USD",
        description: "Atomic test transfer",
      });
    expect(replay.status).toBe(200);
    expect(replay.body.meta.reusedIdempotent).toBe(true);
    expect(replay.body.data.id).toBe(first.body.data.id);

    // Same key + DIFFERENT payload -> 409 conflict
    const conflict = await request(app)
      .post("/api/v1/consistency/transfers")
      .set("Idempotency-Key", "idem-c-001")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "999.0000",
        currency: "USD",
        description: "Tampered payload",
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_KEY_CONFLICT");
  });

  it("rejects invalid input, insufficient funds (respecting holds), and cross-tenant transfers", async () => {
    const app = createApp();

    const invalid = await request(app)
      .post("/api/v1/consistency/transfers")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "-10",
        currency: "USD",
        description: "Bad amount",
      });
    expect(invalid.status).toBe(400);

    // wal_alpha_01 has balance 2500, held 200 -> available 2300
    const overHold = await request(app)
      .post("/api/v1/consistency/transfers")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "2400.00",
        currency: "USD",
        description: "Exceeds available balance",
      });
    expect(overHold.status).toBe(422);
    expect(overHold.body.error.code).toBe("INSUFFICIENT_FUNDS");

    const crossTenant = await request(app)
      .post("/api/v1/consistency/transfers")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_beta_01",
        amount: "10.00",
        currency: "USD",
        description: "Cross tenant attempt",
      });
    expect(crossTenant.status).toBe(403);
  });

  it("rolls back debit, credit, and audit log atomically on mid-transaction failure", async () => {
    const engine = new TransferConsistencyEngine(true);
    const before = engine.listWallets("tenant_alpha");

    await expect(
      engine.executeTransfer({
        tenantId: "tenant_alpha",
        actorId: "u1",
        actorRole: "customer",
        correlationId: "corr-rollback",
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "300.00",
        currency: "USD",
        description: "Rollback test",
        simulateAuditFailure: true,
      })
    ).rejects.toThrow(/rolled back/i);

    expect(engine.listWallets("tenant_alpha")).toEqual(before);
    expect(engine.listAuditLogs("tenant_alpha")).toHaveLength(0);
    expect(engine.getLedgerSumBalance()).toEqual({
      debits: "0.0000",
      credits: "0.0000",
      balanced: true,
    });
  });

  it("prevents double-debit and overdraft under concurrent transfer race conditions", async () => {
    const engine = new TransferConsistencyEngine(true);
    // Available balance in wal_alpha_01 is 2300.00 -> 5 simultaneous 600.00 transfers: max 3 succeed!
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        engine.executeTransfer({
          tenantId: "tenant_alpha",
          actorId: "u1",
          actorRole: "customer",
          correlationId: `corr-race-${i}`,
          sourceWalletId: "wal_alpha_01",
          destinationWalletId: "wal_alpha_02",
          amount: "600.0000",
          currency: "USD",
          description: `Concurrent attempt ${i}`,
        })
      )
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);
    expect(engine.getLedgerSumBalance().balanced).toBe(true);
    const srcAfter = engine.listWallets("tenant_alpha").find((w) => w.id === "wal_alpha_01")!;
    expect(srcAfter.balance).toBe("700.0000");
    expect(srcAfter.available).toBe("500.0000");
  });

  it("reverses a posted transfer cleanly and blocks unauthorized reversal / double reversal", async () => {
    const app = createApp();
    const created = await request(app)
      .post("/api/v1/consistency/transfers")
      .send({
        sourceWalletId: "wal_alpha_01",
        destinationWalletId: "wal_alpha_02",
        amount: "50.00",
        currency: "USD",
        description: "Reversal test",
      });
    const txId = created.body.data.id as string;

    // Customer forbidden
    expect(
      (await request(app).post(`/api/v1/consistency/transfers/${txId}/reverse`).send({ reason: "Nope" })).status
    ).toBe(403);

    // Ops analyst allowed
    const rev = await request(app)
      .post(`/api/v1/consistency/transfers/${txId}/reverse`)
      .set("X-User-Role", "ops_analyst")
      .send({ reason: "Duplicate request verified" });
    expect(rev.status).toBe(201);
    expect(rev.body.meta.ledgerInvariant.balanced).toBe(true);

    // Second reversal rejected
    const second = await request(app)
      .post(`/api/v1/consistency/transfers/${txId}/reverse`)
      .set("X-User-Role", "ops_analyst")
      .send({ reason: "Already reversed" });
    expect(second.status).toBe(409);
  });
});

