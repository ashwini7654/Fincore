import type pg from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  centsToDecimal,
  decimalToCents,
  PostgresFinCoreRepository,
} from "../src/repositories/postgres.repository.js";

function createMockPool(rows: Record<string, unknown>[] = []) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  return { pool: { query } as unknown as pg.Pool, query };
}

describe("Phase 2 — PostgresFinCoreRepository & Decimal Precision", () => {
  it("converts integer cents to NUMERIC(19,4) strings and back without float drift", () => {
    expect(centsToDecimal(0)).toBe("0.0000");
    expect(centsToDecimal(18999)).toBe("189.9900");
    expect(centsToDecimal(1245075)).toBe("12450.7500");
    expect(centsToDecimal(-505)).toBe("-5.0500");

    expect(decimalToCents("0.0000")).toBe(0);
    expect(decimalToCents("189.9900")).toBe(18999);
    expect(decimalToCents("12450.7500")).toBe(1245075);
    expect(decimalToCents("-5.0500")).toBe(-505);
    expect(() => decimalToCents("not-a-number")).toThrow(/Invalid NUMERIC/);
  });

  it("maps wallet rows and computes availableCents = balanceCents - heldCents", async () => {
    const { pool, query } = createMockPool([
      {
        id: "wal_usd_01",
        account_id: "acc_1001",
        wallet_name: "Primary Operating Wallet",
        currency: "USD",
        account_mask: "•••• 4821",
        balance: "12450.7500",
        held_balance: "320.0000",
        status: "active",
        created_at: "2026-10-01T09:05:00.000Z",
        updated_at: "2026-12-21T09:15:00.000Z",
      },
    ]);

    const repo = new PostgresFinCoreRepository(pool);
    const wallets = await repo.listWallets({ currency: "USD", status: "active" });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("WHERE currency = $1 AND status = $2"),
      ["USD", "active"]
    );
    expect(wallets).toHaveLength(1);
    expect(wallets[0].balanceCents).toBe(1245075);
    expect(wallets[0].heldCents).toBe(32000);
    expect(wallets[0].availableCents).toBe(1213075);
    expect(wallets[0].isSimulated).toBe(true);
  });

  it("persists transfers using parameterized NUMERIC(19,4) amounts and idempotency keys", async () => {
    const { pool, query } = createMockPool([
      {
        id: "trf_001",
        reference: "FC-2026-AAA111",
        source_wallet_id: "wal_usd_01",
        beneficiary_id: "ben_01",
        amount: "250.5000",
        currency: "USD",
        description: "Rent split",
        status: "completed",
        idempotency_key: "idem-key-001",
        failure_reason: null,
        created_at: "2026-12-21T10:00:00.000Z",
        updated_at: "2026-12-21T10:00:00.000Z",
      },
    ]);

    const repo = new PostgresFinCoreRepository(pool);
    const created = await repo.createTransfer({
      id: "trf_001",
      reference: "FC-2026-AAA111",
      sourceWalletId: "wal_usd_01",
      beneficiaryId: "ben_01",
      amountCents: 25050,
      currency: "USD",
      description: "Rent split",
      status: "completed",
      idempotencyKey: "idem-key-001",
      createdAt: "2026-12-21T10:00:00.000Z",
      updatedAt: "2026-12-21T10:00:00.000Z",
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO transfers"),
      expect.arrayContaining(["trf_001", "250.5000", "idem-key-001"])
    );
    expect(created.amountCents).toBe(25050);
    expect(created.idempotencyKey).toBe("idem-key-001");
  });

  it("maps dispute reference_id with fallback to payment_intent_id", async () => {
    const { pool } = createMockPool([
      {
        id: "dsp_1",
        wallet_id: "wal_usd_01",
        reference_id: null,
        payment_intent_id: "pi_seed_001",
        transaction_id: null,
        amount: "189.9900",
        currency: "USD",
        reason: "Duplicate charge",
        description: "Duplicate charge reported by user.",
        status: "under_review",
        resolution_note: null,
        created_at: "2026-12-20T10:00:00.000Z",
        updated_at: "2026-12-20T14:00:00.000Z",
      },
    ]);

    const repo = new PostgresFinCoreRepository(pool);
    const dispute = await repo.getDisputeById("dsp_1");
    expect(dispute?.referenceId).toBe("pi_seed_001");
    expect(dispute?.amountCents).toBe(18999);
  });

  it("records AI run metadata without storing raw prompt text", async () => {
    const { pool, query } = createMockPool([
      {
        id: "air_1",
        correlation_id: "corr-1",
        prompt_id: "transfer-explainer",
        prompt_version: "1.0.0",
        provider: "mock",
        model: "deterministic-mock-v1",
        outcome: "success",
        attempts: 1,
        latency_ms: 12,
        prompt_tokens: 20,
        completion_tokens: 30,
        total_tokens: 50,
        used_fallback: false,
        error_code: null,
        prompt_char_count: 85,
        actor_role: "customer",
        created_at: "2026-12-21T12:00:00.000Z",
      },
    ]);

    const repo = new PostgresFinCoreRepository(pool);
    const saved = await repo.recordAiRun({
      id: "air_1",
      correlationId: "corr-1",
      promptId: "transfer-explainer",
      promptVersion: "1.0.0",
      provider: "mock",
      model: "deterministic-mock-v1",
      outcome: "success",
      attempts: 1,
      latencyMs: 12,
      tokenUsage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
      usedFallback: false,
      promptCharCount: 85,
      role: "customer",
      createdAt: "2026-12-21T12:00:00.000Z",
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO ai_runs"),
      expect.any(Array)
    );
    expect(saved.tokenUsage.totalTokens).toBe(50);
  });
});
