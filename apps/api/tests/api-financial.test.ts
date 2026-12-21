import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { redactSensitiveText } from "../src/lib/errors.js";

describe("FinCore Financial REST APIs (/api/v1)", () => {
  it("echoes correlation IDs and serves /health", async () => {
    const app = createApp();
    const res = await request(app)
      .get("/health")
      .set("x-correlation-id", "corr-test-123456");

    expect(res.status).toBe(200);
    expect(res.headers["x-correlation-id"]).toBe("corr-test-123456");
    expect(res.body.status).toBe("ok");
    expect(res.body.apiVersion).toBe("v1");
  });

  it("supports accounts, wallets, and beneficiaries CRUD with pagination/filtering", async () => {
    const app = createApp();

    const accRes = await request(app)
      .post("/api/v1/accounts")
      .send({
        holderName: "Priya Nair (Synthetic)",
        email: "priya.synthetic@fincore.example",
        type: "business",
      });
    expect(accRes.status).toBe(201);
    const accountId = accRes.body.data.id as string;
    expect(accRes.body.meta.apiVersion).toBe("v1");
    expect(accRes.body.meta.correlationId).toBeTruthy();

    const walRes = await request(app)
      .post("/api/v1/wallets")
      .send({
        accountId,
        name: "Business USD Wallet",
        currency: "USD",
        initialBalanceCents: 250_000,
      });
    expect(walRes.status).toBe(201);

    const listWallets = await request(app).get(
      `/api/v1/wallets?currency=USD&page=1&limit=1`
    );
    expect(listWallets.status).toBe(200);
    expect(listWallets.body.data).toHaveLength(1);
    expect(listWallets.body.meta.pagination.total).toBeGreaterThanOrEqual(2);

    const benRes = await request(app)
      .post("/api/v1/beneficiaries")
      .send({
        accountId,
        name: "Demo Vendor",
        institution: "Sandbox Clearing",
        accountLast4: "4321",
        currency: "USD",
      });
    expect(benRes.status).toBe(201);

    const delRes = await request(app).delete(
      `/api/v1/beneficiaries/${benRes.body.data.id}`
    );
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
  });

  it("executes transfers with idempotency, balance updates, and reversals (prevents double reversal)", async () => {
    const app = createApp();
    const idemKey = "idem-transfer-001";

    const first = await request(app)
      .post("/api/v1/transfers")
      .set("idempotency-key", idemKey)
      .send({
        sourceWalletId: "wal_usd_01",
        beneficiaryId: "ben_01",
        amountCents: 10_000,
        currency: "USD",
        description: "Test idempotent transfer",
      });
    expect(first.status).toBe(201);

    const replay = await request(app)
      .post("/api/v1/transfers")
      .set("idempotency-key", idemKey)
      .send({
        sourceWalletId: "wal_usd_01",
        beneficiaryId: "ben_01",
        amountCents: 10_000,
        currency: "USD",
        description: "Test idempotent transfer",
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(first.body.data.id);

    const revRes = await request(app)
      .post("/api/v1/reversals")
      .send({
        transferId: first.body.data.id,
        reason: "Customer requested reversal",
      });
    expect(revRes.status).toBe(201);
    expect(revRes.body.data.status).toBe("completed");

    const doubleRev = await request(app)
      .post("/api/v1/reversals")
      .send({
        transferId: first.body.data.id,
        reason: "Duplicate reversal attempt",
      });
    expect(doubleRev.status).toBe(409);
  });

  it("handles payment intents lifecycle and refunds (enforces refund ceiling)", async () => {
    const app = createApp();

    const piRes = await request(app)
      .post("/api/v1/payment-intents")
      .send({
        walletId: "wal_usd_01",
        amountCents: 5_000,
        currency: "USD",
        merchantName: "Test Merchant",
        description: "Synthetic checkout",
      });
    expect(piRes.status).toBe(201);
    expect(piRes.body.data.status).toBe("requires_confirmation");

    const confirmRes = await request(app).post(
      `/api/v1/payment-intents/${piRes.body.data.id}/confirm`
    );
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.status).toBe("succeeded");

    const overRefund = await request(app)
      .post("/api/v1/refunds")
      .send({
        paymentIntentId: piRes.body.data.id,
        amountCents: 9_999,
        reason: "Exceeds original charge",
      });
    expect(overRefund.status).toBe(422);
    expect(overRefund.body.error.code).toBe("REFUND_EXCEEDS_AMOUNT");

    const refundRes = await request(app)
      .post("/api/v1/refunds")
      .send({
        paymentIntentId: piRes.body.data.id,
        amountCents: 5_000,
        reason: "Full synthetic refund",
      });
    expect(refundRes.status).toBe(201);

    const cancelRes = await request(app).post(
      `/api/v1/payment-intents/${piRes.body.data.id}/cancel`
    );
    expect(cancelRes.status).toBe(409);
  });

  it("rejects invalid inputs, insufficient funds, and currency mismatches", async () => {
    const app = createApp();

    const badTransfer = await request(app)
      .post("/api/v1/transfers")
      .send({
        sourceWalletId: "wal_usd_01",
        beneficiaryId: "ben_01",
        amountCents: -100,
        currency: "USD",
        description: "a",
      });
    expect(badTransfer.status).toBe(400);
    expect(badTransfer.body.error.code).toBe("VALIDATION_ERROR");

    const overBalance = await request(app)
      .post("/api/v1/transfers")
      .send({
        sourceWalletId: "wal_usd_01",
        beneficiaryId: "ben_01",
        amountCents: 2_000_000,
        currency: "USD",
        description: "Insufficient balance test",
      });
    expect(overBalance.status).toBe(422);
    expect(overBalance.body.error.code).toBe("INSUFFICIENT_FUNDS");

    const mismatch = await request(app)
      .post("/api/v1/transfers")
      .send({
        sourceWalletId: "wal_usd_01",
        beneficiaryId: "ben_02",
        amountCents: 500,
        currency: "EUR",
        description: "Currency mismatch test",
      });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error.code).toBe("CURRENCY_MISMATCH");
  });

  it("enforces role boundaries on disputes and wallet status updates, and generates statements", async () => {
    const app = createApp();

    const createDispute = await request(app)
      .post("/api/v1/disputes")
      .send({
        referenceId: "pi_2001",
        walletId: "wal_usd_01",
        amountCents: 5000,
        currency: "USD",
        reason: "Incorrect amount",
        description: "Simulated amount mismatch on receipt.",
      });
    expect(createDispute.status).toBe(201);

    const customerForbidden = await request(app)
      .patch(`/api/v1/disputes/${createDispute.body.data.id}/status`)
      .set("x-user-role", "customer")
      .send({ status: "resolved" });
    expect(customerForbidden.status).toBe(403);
    expect(customerForbidden.body.error.code).toBe("FORBIDDEN");

    const opsAllowed = await request(app)
      .patch(`/api/v1/disputes/${createDispute.body.data.id}/status`)
      .set("x-user-role", "ops_analyst")
      .send({ status: "resolved", resolutionNote: "Verified synthetic refund." });
    expect(opsAllowed.status).toBe(200);
    expect(opsAllowed.body.data.status).toBe("resolved");

    const freezeForbidden = await request(app)
      .patch("/api/v1/wallets/wal_usd_01/status")
      .set("x-user-role", "customer")
      .send({ status: "frozen" });
    expect(freezeForbidden.status).toBe(403);

    const stmtRes = await request(app)
      .post("/api/v1/statements/generate")
      .send({ walletId: "wal_usd_01", period: "2026-12" });
    expect(stmtRes.status).toBe(201);
    expect(stmtRes.body.data.period).toBe("2026-12");
  });

  it("handles malformed JSON, unknown routes, and redacts sensitive text safely", async () => {
    const app = createApp();

    const badJson = await request(app)
      .post("/api/v1/accounts")
      .set("Content-Type", "application/json")
      .send("{invalid");
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe("INVALID_JSON");

    const missing = await request(app).get("/api/v1/does-not-exist");
    expect(missing.status).toBe(404);
    expect(missing.body.error.correlationId).toBeTruthy();

    const redacted = redactSensitiveText(
      "Authorization Bearer sk-test1234567890 postgres://user:pass@localhost/db"
    );
    expect(redacted).not.toMatch(/sk-test/i);
    expect(redacted).not.toMatch(/postgres:\/\//i);
  });
});

