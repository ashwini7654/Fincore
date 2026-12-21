import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Deterministic synthetic test-data factory & double-entry ledger harness
 * for Assessment 12 regression tests. Zero real PII or banking credentials.
 */

const SCALE = 10_000n;

export function toScaled(amount: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(amount.trim());
  if (!m) throw new Error(`Invalid decimal string: ${amount}`);
  const sign = m[1] === "-" ? -1n : 1n;
  return sign * (BigInt(m[2]) * SCALE + BigInt((m[3] ?? "").padEnd(4, "0")));
}

export function fromScaled(value: bigint): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  return `${neg ? "-" : ""}${abs / SCALE}.${(abs % SCALE).toString().padStart(4, "0")}`;
}

export type TxState = "initiated" | "pending" | "posted" | "failed" | "reversed";

export const VALID_TX_TRANSITIONS: Record<TxState, ReadonlySet<TxState>> = {
  initiated: new Set(["pending", "failed"]),
  pending: new Set(["posted", "failed"]),
  posted: new Set(["reversed"]),
  failed: new Set([]),
  reversed: new Set([]),
};

export interface SyntheticWallet {
  id: string;
  currency: "USD" | "EUR" | "GBP";
  balanceScaled: bigint;
  heldScaled: bigint;
}

export interface ImmutableLedgerEntry {
  readonly id: string;
  readonly txId: string;
  readonly walletId: string;
  readonly direction: "debit" | "credit";
  readonly amountScaled: bigint;
  readonly currency: "USD" | "EUR" | "GBP";
}

export class TestLedgerHarness {
  public readonly wallets = new Map<string, SyntheticWallet>();
  public readonly entries: ImmutableLedgerEntry[] = [];
  private readonly idempotency = new Map<string, { payloadKey: string; txId: string }>();
  private readonly txStates = new Map<string, TxState>();
  private readonly paymentCaptured = new Map<string, bigint>();
  private readonly paymentRefunded = new Map<string, bigint>();
  private readonly webhookSeen = new Set<string>();
  private lock: Promise<void> = Promise.resolve();

  constructor() {
    this.wallets.set("wal_system", { id: "wal_system", currency: "USD", balanceScaled: toScaled("100000.0000"), heldScaled: 0n });
    this.wallets.set("wal_alice", { id: "wal_alice", currency: "USD", balanceScaled: 0n, heldScaled: 0n });
    this.wallets.set("wal_bob", { id: "wal_bob", currency: "USD", balanceScaled: 0n, heldScaled: 0n });
    this.wallets.set("wal_fees", { id: "wal_fees", currency: "USD", balanceScaled: 0n, heldScaled: 0n });
    this.wallets.set("wal_merchant", { id: "wal_merchant", currency: "USD", balanceScaled: 0n, heldScaled: 0n });
  }

  private async runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.lock;
    let release!: () => void;
    this.lock = new Promise<void>((res) => { release = res; });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async postTransfer(params: {
    srcId: string;
    dstId: string;
    amount: string;
    idempotencyKey?: string;
    fee?: string;
    paymentId?: string;
  }): Promise<{ txId: string; reused: boolean }> {
    return this.runSerialized(async () => {
      const amountScaled = toScaled(params.amount);
      const feeScaled = params.fee ? toScaled(params.fee) : 0n;
      if (amountScaled <= 0n || feeScaled < 0n) {
        throw new Error("INVALID_AMOUNT");
      }

      const payloadKey = `${params.srcId}:${params.dstId}:${amountScaled}:${feeScaled}`;
      if (params.idempotencyKey) {
        const hit = this.idempotency.get(params.idempotencyKey);
        if (hit) {
          if (hit.payloadKey !== payloadKey) {
            throw new Error("IDEMPOTENCY_KEY_CONFLICT");
          }
          return { txId: hit.txId, reused: true };
        }
      }

      const src = this.wallets.get(params.srcId)!;
      const dst = this.wallets.get(params.dstId)!;
      const totalDebit = amountScaled + feeScaled;
      if (totalDebit > src.balanceScaled - src.heldScaled) {
        throw new Error("INSUFFICIENT_FUNDS");
      }

      const txId = `tx_${randomUUID().slice(0, 8)}`;
      const txEntries: ImmutableLedgerEntry[] = [
        Object.freeze({ id: `le_${randomUUID().slice(0, 6)}`, txId, walletId: src.id, direction: "debit", amountScaled: totalDebit, currency: src.currency }),
        Object.freeze({ id: `le_${randomUUID().slice(0, 6)}`, txId, walletId: dst.id, direction: "credit", amountScaled, currency: dst.currency }),
      ];
      if (feeScaled > 0n) {
        txEntries.push(
          Object.freeze({ id: `le_${randomUUID().slice(0, 6)}`, txId, walletId: "wal_fees", direction: "credit", amountScaled: feeScaled, currency: "USD" })
        );
      }

      // Verify double-entry balance invariant BEFORE committing
      const debits = txEntries.filter((e) => e.direction === "debit").reduce((s, e) => s + e.amountScaled, 0n);
      const credits = txEntries.filter((e) => e.direction === "credit").reduce((s, e) => s + e.amountScaled, 0n);
      if (debits !== credits) throw new Error("UNBALANCED_TRANSACTION");

      src.balanceScaled -= totalDebit;
      dst.balanceScaled += amountScaled;
      if (feeScaled > 0n) {
        this.wallets.get("wal_fees")!.balanceScaled += feeScaled;
      }

      this.entries.push(...txEntries);
      this.txStates.set(txId, "posted");
      if (params.idempotencyKey) {
        this.idempotency.set(params.idempotencyKey, { payloadKey, txId });
      }
      if (params.paymentId) {
        this.paymentCaptured.set(params.paymentId, amountScaled);
        this.paymentRefunded.set(params.paymentId, 0n);
      }
      return { txId, reused: false };
    });
  }

  async refundPayment(paymentId: string, amount: string): Promise<void> {
    const captured = this.paymentCaptured.get(paymentId);
    if (captured === undefined) throw new Error("PAYMENT_NOT_FOUND");
    const refunded = this.paymentRefunded.get(paymentId) ?? 0n;
    const reqScaled = toScaled(amount);
    if (reqScaled <= 0n || refunded + reqScaled > captured) {
      throw new Error("REFUND_EXCEEDS_CAPTURED");
    }
    await this.postTransfer({ srcId: "wal_merchant", dstId: "wal_alice", amount });
    this.paymentRefunded.set(paymentId, refunded + reqScaled);
  }

  async reverseTransaction(txId: string): Promise<string> {
    const state = this.txStates.get(txId);
    if (!state) throw new Error("TX_NOT_FOUND");
    if (!VALID_TX_TRANSITIONS[state].has("reversed")) {
      throw new Error("INVALID_STATE_TRANSITION");
    }
    const orig = this.entries.filter((e) => e.txId === txId);
    const revId = `rev_${randomUUID().slice(0, 8)}`;
    for (const e of orig) {
      const opposite = e.direction === "debit" ? "credit" : "debit";
      const w = this.wallets.get(e.walletId)!;
      w.balanceScaled += opposite === "credit" ? e.amountScaled : -e.amountScaled;
      this.entries.push(
        Object.freeze({
          id: `le_${randomUUID().slice(0, 6)}`,
          txId: revId,
          walletId: e.walletId,
          direction: opposite,
          amountScaled: e.amountScaled,
          currency: e.currency,
        })
      );
    }
    this.txStates.set(txId, "reversed");
    this.txStates.set(revId, "posted");
    return revId;
  }

  placeHold(walletId: string, amount: string): void {
    const w = this.wallets.get(walletId)!;
    const amt = toScaled(amount);
    if (amt > w.balanceScaled - w.heldScaled) throw new Error("INSUFFICIENT_AVAILABLE");
    w.heldScaled += amt;
  }

  verifyWebhook(secret: string, tsHeader: string, sigHeader: string, rawBody: string, eventId: string, nowSec: number): "processed" | "duplicate" {
    const ts = Number.parseInt(tsHeader, 10);
    if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) {
      throw new Error("WEBHOOK_TIMESTAMP_EXPIRED");
    }
    const expected = createHmac("sha256", secret).update(`${tsHeader}.${rawBody}`).digest("hex");
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(sigHeader, "hex");
    if (a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error("INVALID_WEBHOOK_SIGNATURE");
    }
    if (this.webhookSeen.has(eventId)) return "duplicate";
    this.webhookSeen.add(eventId);
    return "processed";
  }

  assertAllInvariants(): void {
    let totalDebits = 0n;
    let totalCredits = 0n;
    const byWallet = new Map<string, bigint>();
    for (const [id] of this.wallets) {
      byWallet.set(id, id === "wal_system" ? toScaled("100000.0000") : 0n);
    }
    for (const e of this.entries) {
      if (e.direction === "debit") {
        totalDebits += e.amountScaled;
        byWallet.set(e.walletId, (byWallet.get(e.walletId) ?? 0n) - e.amountScaled);
      } else {
        totalCredits += e.amountScaled;
        byWallet.set(e.walletId, (byWallet.get(e.walletId) ?? 0n) + e.amountScaled);
      }
    }
    if (totalDebits !== totalCredits) {
      throw new Error(`Global ledger unbalanced: debits=${totalDebits} credits=${totalCredits}`);
    }
    for (const [id, w] of this.wallets) {
      if (w.balanceScaled !== byWallet.get(id)) {
        throw new Error(`Wallet ${id} balance mismatch vs sum of posted ledger entries`);
      }
      if (w.balanceScaled < 0n || w.heldScaled > w.balanceScaled) {
        throw new Error(`Wallet ${id} violated non-negative/hold invariant`);
      }
    }
  }
}

