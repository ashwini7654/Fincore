import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  fromScaled,
  TestLedgerHarness,
  toScaled,
  VALID_TX_TRANSITIONS,
} from "./factories/synthetic-ledger.js";

describe("Assessment 12 — Ledger, Payment & Webhook Regression Suite", () => {
  it("enforces exact Decimal precision with zero floating-point drift", () => {
    expect(fromScaled(toScaled("0.10") + toScaled("0.20"))).toBe("0.3000");
    expect(fromScaled(toScaled("1000.0000") - toScaled("0.0001"))).toBe("999.9999");
  });

  it("enforces immutability of posted entries and explicit state transitions", async () => {
    const ledger = new TestLedgerHarness();
    await ledger.postTransfer({ srcId: "wal_system", dstId: "wal_alice", amount: "500.00" });

    expect(Object.isFrozen(ledger.entries[0])).toBe(true);
    expect(VALID_TX_TRANSITIONS.failed.has("posted")).toBe(false);
    expect(VALID_TX_TRANSITIONS.reversed.has("posted")).toBe(false);
    ledger.assertAllInvariants();
  });

  it("deduplicates idempotent retries and rejects tampered payload conflicts", async () => {
    const ledger = new TestLedgerHarness();
    await ledger.postTransfer({ srcId: "wal_system", dstId: "wal_alice", amount: "500.00" });

    const first = await ledger.postTransfer({
      srcId: "wal_alice",
      dstId: "wal_bob",
      amount: "100.00",
      idempotencyKey: "k-123",
    });
    const replay = await ledger.postTransfer({
      srcId: "wal_alice",
      dstId: "wal_bob",
      amount: "100.00",
      idempotencyKey: "k-123",
    });
    expect(replay.reused).toBe(true);
    expect(replay.txId).toBe(first.txId);

    await expect(
      ledger.postTransfer({
        srcId: "wal_alice",
        dstId: "wal_bob",
        amount: "250.00",
        idempotencyKey: "k-123",
      })
    ).rejects.toThrow("IDEMPOTENCY_KEY_CONFLICT");

    ledger.assertAllInvariants();
  });

  it("prevents overdraft under 10-way concurrent race conditions", async () => {
    const ledger = new TestLedgerHarness();
    await ledger.postTransfer({ srcId: "wal_system", dstId: "wal_alice", amount: "1000.00" });
    ledger.placeHold("wal_alice", "100.00"); // available = 900.00

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        ledger.postTransfer({ srcId: "wal_alice", dstId: "wal_bob", amount: "200.00" })
      )
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(6);
    expect(fromScaled(ledger.wallets.get("wal_alice")!.balanceScaled)).toBe("200.0000");
    ledger.assertAllInvariants();
  });

  it("validates HMAC webhook signatures, stale timestamp replay, and deduplication", () => {
    const ledger = new TestLedgerHarness();
    const secret = "whsec_synthetic_test_only";
    const body = JSON.stringify({ eventId: "evt_r1", type: "payment.captured" });
    const now = 1_766_000_000;
    const validTs = String(now);
    const validSig = createHmac("sha256", secret).update(`${validTs}.${body}`).digest("hex");

    expect(() => ledger.verifyWebhook(secret, validTs, "00".repeat(32), body, "evt_r1", now)).toThrow("INVALID_WEBHOOK_SIGNATURE");
    const staleTs = String(now - 600);
    const staleSig = createHmac("sha256", secret).update(`${staleTs}.${body}`).digest("hex");
    expect(() => ledger.verifyWebhook(secret, staleTs, staleSig, body, "evt_r1", now)).toThrow("WEBHOOK_TIMESTAMP_EXPIRED");

    expect(ledger.verifyWebhook(secret, validTs, validSig, body, "evt_r1", now)).toBe("processed");
    expect(ledger.verifyWebhook(secret, validTs, validSig, body, "evt_r1", now)).toBe("duplicate");
  });

  it("passes end-to-end reconciliation across deposits, transfers, fees, holds, partial refunds, and reversals", async () => {
    const ledger = new TestLedgerHarness();

    // 1. Deposit
    await ledger.postTransfer({ srcId: "wal_system", dstId: "wal_alice", amount: "2000.00" });
    // 2. Peer transfer + fee
    const t2 = await ledger.postTransfer({ srcId: "wal_alice", dstId: "wal_bob", amount: "250.00", fee: "2.50" });
    // 3. Payment capture + partial refund
    await ledger.postTransfer({ srcId: "wal_alice", dstId: "wal_merchant", amount: "189.99", paymentId: "pmt_1" });
    await ledger.refundPayment("pmt_1", "89.99");
    await expect(ledger.refundPayment("pmt_1", "150.00")).rejects.toThrow("REFUND_EXCEEDS_CAPTURED");
    // 4. Reversal of transfer+fee
    await ledger.reverseTransaction(t2.txId);
    await expect(ledger.reverseTransaction(t2.txId)).rejects.toThrow("INVALID_STATE_TRANSITION");
    // 5. Hold
    ledger.placeHold("wal_alice", "100.00");

    // Final invariant verification across ALL wallets and posted immutable entries
    ledger.assertAllInvariants();
    expect(fromScaled(ledger.wallets.get("wal_alice")!.balanceScaled)).toBe("1900.0000");
    expect(fromScaled(ledger.wallets.get("wal_merchant")!.balanceScaled)).toBe("100.0000");
    expect(fromScaled(ledger.wallets.get("wal_bob")!.balanceScaled)).toBe("0.0000");
    expect(fromScaled(ledger.wallets.get("wal_fees")!.balanceScaled)).toBe("0.0000");
  });
});

