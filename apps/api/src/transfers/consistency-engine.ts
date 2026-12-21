import { createHash, randomUUID } from "node:crypto";
import { assertTransferTransition, type TransferState } from "./state-machine.js";

/**
 * Atomic Double-Entry Transfer Consistency Engine.
 *
 * Concurrency strategy:
 * - Pessimistic row-level lock semantics (`SELECT ... FOR UPDATE` in PostgreSQL)
 *   acquired in deterministic sorted wallet-ID order to prevent deadlocks.
 * - Optimistic `version` counter also increments on every committed balance mutation
 *   for conflict observability & auditability.
 * - Transactional boundary: debit, credit, wallet balance updates, idempotency
 *   record, and immutable audit log commit or roll back atomically together.
 * - Exact money arithmetic via BigInt scaled by 10_000n (matches NUMERIC(19, 4)).
 */

const SCALE = 10_000n;

export type CurrencyCode = "USD" | "EUR" | "GBP";

export function parseMoneyScaled(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid decimal money string: "${value}"`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]) * SCALE;
  const frac = BigInt((match[3] ?? "").padEnd(4, "0"));
  return sign * (whole + frac);
}

export function formatMoneyScaled(scaled: bigint): string {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(4, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export class TransferEngineError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "TransferEngineError";
  }
}

export interface ConsistentWallet {
  id: string;
  tenantId: string;
  ownerId: string;
  name: string;
  currency: CurrencyCode;
  balanceScaled: bigint;
  heldScaled: bigint;
  status: "active" | "frozen";
  version: number;
}

export interface ConsistentTransferRecord {
  id: string;
  tenantId: string;
  sourceWalletId: string;
  destinationWalletId: string;
  amount: string;
  currency: CurrencyCode;
  description: string;
  state: TransferState;
  stateHistory: TransferState[];
  idempotencyKey?: string;
  payloadHash?: string;
  reversalOfTransferId?: string;
  createdBy: string;
  createdAt: string;
}

export interface LedgerEntryRecord {
  id: string;
  tenantId: string;
  transferId: string;
  walletId: string;
  entryType: "debit" | "credit";
  amount: string;
  currency: CurrencyCode;
  createdAt: string;
}

export interface ConsistencyAuditRecord {
  id: string;
  tenantId: string;
  actorId: string;
  actorRole: string;
  action: string;
  transferId: string;
  correlationId: string;
  createdAt: string;
}

export interface ExecuteTransferInput {
  tenantId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  sourceWalletId: string;
  destinationWalletId: string;
  amount: string;
  currency: CurrencyCode;
  description: string;
  idempotencyKey?: string;
  simulateAuditFailure?: boolean; // Tests atomic rollback across debit+credit+audit
}

export interface ExecuteTransferResult {
  transfer: ConsistentTransferRecord;
  entries: LedgerEntryRecord[];
  reusedIdempotent: boolean;
}

function hashPayload(input: ExecuteTransferInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        tenantId: input.tenantId,
        sourceWalletId: input.sourceWalletId,
        destinationWalletId: input.destinationWalletId,
        amount: formatMoneyScaled(parseMoneyScaled(input.amount)),
        currency: input.currency,
        description: input.description.trim(),
      })
    )
    .digest("hex");
}

/**
 * Simple FIFO async lock manager simulating PostgreSQL row-level `FOR UPDATE`
 * locks in deterministic sorted key order (deadlock-free).
 */
class SortedRowLockManager {
  private queues = new Map<string, Promise<void>>();

  async acquireAll<T>(walletIds: string[], fn: () => Promise<T>): Promise<T> {
    const sorted = Array.from(new Set(walletIds)).sort();
    const releases: Array<() => void> = [];

    for (const key of sorted) {
      const prev = this.queues.get(key) ?? Promise.resolve();
      let release!: () => void;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      this.queues.set(key, prev.then(() => next));
      await prev;
      releases.push(release);
    }

    try {
      return await fn();
    } finally {
      for (const release of releases.reverse()) {
        release();
      }
    }
  }
}

export class TransferConsistencyEngine {
  private wallets = new Map<string, ConsistentWallet>();
  private transfers = new Map<string, ConsistentTransferRecord>();
  private ledgerEntries: LedgerEntryRecord[] = [];
  private auditLogs: ConsistencyAuditRecord[] = [];
  private idempotencyIndex = new Map<string, string>(); // `${tenantId}:${key}` -> transferId
  private locks = new SortedRowLockManager();

  constructor(seedDefaults = true) {
    if (seedDefaults) {
      this.seedSyntheticWallets();
    }
  }

  private seedSyntheticWallets(): void {
    const seeds: ConsistentWallet[] = [
      {
        id: "wal_alpha_01",
        tenantId: "tenant_alpha",
        ownerId: "usr_alpha_01",
        name: "Alpha Primary USD",
        currency: "USD",
        balanceScaled: parseMoneyScaled("2500.0000"),
        heldScaled: parseMoneyScaled("200.0000"),
        status: "active",
        version: 1,
      },
      {
        id: "wal_alpha_02",
        tenantId: "tenant_alpha",
        ownerId: "usr_alpha_02",
        name: "Alpha Recipient USD",
        currency: "USD",
        balanceScaled: parseMoneyScaled("500.0000"),
        heldScaled: 0n,
        status: "active",
        version: 1,
      },
      {
        id: "wal_alpha_eur",
        tenantId: "tenant_alpha",
        ownerId: "usr_alpha_01",
        name: "Alpha Travel EUR",
        currency: "EUR",
        balanceScaled: parseMoneyScaled("1000.0000"),
        heldScaled: 0n,
        status: "active",
        version: 1,
      },
      {
        id: "wal_beta_01",
        tenantId: "tenant_beta",
        ownerId: "usr_beta_01",
        name: "Beta Treasury USD",
        currency: "USD",
        balanceScaled: parseMoneyScaled("5000.0000"),
        heldScaled: 0n,
        status: "active",
        version: 1,
      },
    ];
    for (const w of seeds) {
      this.wallets.set(w.id, { ...w });
    }
  }

  async executeTransfer(
    input: ExecuteTransferInput
  ): Promise<ExecuteTransferResult> {
    if (input.sourceWalletId === input.destinationWalletId) {
      throw new TransferEngineError(
        400,
        "SAME_WALLET_TRANSFER",
        "Source and destination wallets must be different."
      );
    }

    let amountScaled: bigint;
    try {
      amountScaled = parseMoneyScaled(input.amount);
    } catch {
      throw new TransferEngineError(
        400,
        "INVALID_AMOUNT",
        "Amount must be a valid decimal string with up to 4 fractional digits."
      );
    }

    if (amountScaled <= 0n) {
      throw new TransferEngineError(
        400,
        "INVALID_AMOUNT",
        "Transfer amount must be strictly positive."
      );
    }

    const formattedAmount = formatMoneyScaled(amountScaled);
    const payloadHash = hashPayload(input);

    return this.locks.acquireAll(
      [input.sourceWalletId, input.destinationWalletId],
      async () => {
        // 1. Idempotency check under lock
        if (input.idempotencyKey) {
          const idemLookupKey = `${input.tenantId}:${input.idempotencyKey}`;
          const existingId = this.idempotencyIndex.get(idemLookupKey);
          if (existingId) {
            const existing = this.transfers.get(existingId)!;
            if (existing.payloadHash !== payloadHash) {
              throw new TransferEngineError(
                409,
                "IDEMPOTENCY_KEY_CONFLICT",
                "Idempotency key was already used with different transfer parameters."
              );
            }
            return {
              transfer: { ...existing, stateHistory: [...existing.stateHistory] },
              entries: this.ledgerEntries.filter((e) => e.transferId === existing.id),
              reusedIdempotent: true,
            };
          }
        }

        // 2. Load & authorize wallets
        const src = this.wallets.get(input.sourceWalletId);
        const dst = this.wallets.get(input.destinationWalletId);
        if (!src || !dst) {
          throw new TransferEngineError(404, "WALLET_NOT_FOUND", "Source or destination wallet not found.");
        }
        if (src.tenantId !== input.tenantId || dst.tenantId !== input.tenantId) {
          throw new TransferEngineError(403, "CROSS_TENANT_FORBIDDEN", "Cross-tenant transfer is forbidden.");
        }
        if (src.status !== "active" || dst.status !== "active") {
          throw new TransferEngineError(422, "WALLET_INACTIVE", "Both wallets must be active.");
        }
        if (src.currency !== input.currency || dst.currency !== input.currency) {
          throw new TransferEngineError(422, "CURRENCY_MISMATCH", "Transfer currency must match both wallets.");
        }

        const available = src.balanceScaled - src.heldScaled;
        if (amountScaled > available) {
          throw new TransferEngineError(
            422,
            "INSUFFICIENT_FUNDS",
            "Insufficient available simulated balance (respecting active holds)."
          );
        }

        // 3. Snapshot state for atomic commit/rollback
        const srcSnapshot = { ...src };
        const dstSnapshot = { ...dst };
        const prevEntryCount = this.ledgerEntries.length;
        const prevAuditCount = this.auditLogs.length;

        const now = new Date().toISOString();
        const transferId = `trf_${randomUUID().slice(0, 10)}`;
        const stateHistory: TransferState[] = ["initiated"];

        try {
          assertTransferTransition("initiated", "pending");
          stateHistory.push("pending");

          const debitEntry: LedgerEntryRecord = {
            id: `le_${randomUUID().slice(0, 10)}`,
            tenantId: input.tenantId,
            transferId,
            walletId: src.id,
            entryType: "debit",
            amount: formattedAmount,
            currency: input.currency,
            createdAt: now,
          };
          const creditEntry: LedgerEntryRecord = {
            id: `le_${randomUUID().slice(0, 10)}`,
            tenantId: input.tenantId,
            transferId,
            walletId: dst.id,
            entryType: "credit",
            amount: formattedAmount,
            currency: input.currency,
            createdAt: now,
          };

          // Double-entry invariant check
          if (parseMoneyScaled(debitEntry.amount) !== parseMoneyScaled(creditEntry.amount)) {
            throw new TransferEngineError(500, "UNBALANCED_LEDGER", "Debits must equal credits.");
          }

          src.balanceScaled -= amountScaled;
          src.version += 1;
          dst.balanceScaled += amountScaled;
          dst.version += 1;

          this.ledgerEntries.push(debitEntry, creditEntry);

          if (input.simulateAuditFailure) {
            throw new TransferEngineError(
              500,
              "AUDIT_WRITE_FAILED",
              "Simulated audit log write failure — full transaction rolled back."
            );
          }

          this.auditLogs.unshift({
            id: `aud_${randomUUID().slice(0, 10)}`,
            tenantId: input.tenantId,
            actorId: input.actorId,
            actorRole: input.actorRole,
            action: "TRANSFER_POSTED",
            transferId,
            correlationId: input.correlationId,
            createdAt: now,
          });

          assertTransferTransition("pending", "posted");
          stateHistory.push("posted");

          const record: ConsistentTransferRecord = {
            id: transferId,
            tenantId: input.tenantId,
            sourceWalletId: src.id,
            destinationWalletId: dst.id,
            amount: formattedAmount,
            currency: input.currency,
            description: input.description.trim(),
            state: "posted",
            stateHistory,
            idempotencyKey: input.idempotencyKey,
            payloadHash,
            createdBy: input.actorId,
            createdAt: now,
          };

          this.transfers.set(transferId, record);
          if (input.idempotencyKey) {
            this.idempotencyIndex.set(`${input.tenantId}:${input.idempotencyKey}`, transferId);
          }

          return {
            transfer: { ...record, stateHistory: [...record.stateHistory] },
            entries: [debitEntry, creditEntry],
            reusedIdempotent: false,
          };
        } catch (err) {
          // ATOMIC ROLLBACK: restore wallets, entries, and audit logs cleanly
          this.wallets.set(src.id, srcSnapshot);
          this.wallets.set(dst.id, dstSnapshot);
          this.ledgerEntries.length = prevEntryCount;
          this.auditLogs.length = prevAuditCount;
          throw err;
        }
      }
    );
  }

  async reverseTransfer(params: {
    tenantId: string;
    transferId: string;
    actorId: string;
    actorRole: string;
    correlationId: string;
    reason: string;
  }): Promise<ExecuteTransferResult> {
    const orig = this.transfers.get(params.transferId);
    if (!orig || orig.tenantId !== params.tenantId) {
      throw new TransferEngineError(404, "TRANSFER_NOT_FOUND", "Transfer not found.");
    }
    if (orig.state !== "posted") {
      throw new TransferEngineError(
        409,
        "INVALID_STATE_TRANSITION",
        `Transfer in state "${orig.state}" cannot be reversed.`
      );
    }

    const revResult = await this.executeTransfer({
      tenantId: orig.tenantId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      correlationId: params.correlationId,
      sourceWalletId: orig.destinationWalletId,
      destinationWalletId: orig.sourceWalletId,
      amount: orig.amount,
      currency: orig.currency,
      description: `Reversal of ${orig.id}: ${params.reason}`,
      idempotencyKey: `rev:${orig.id}`,
    });

    assertTransferTransition(orig.state, "reversed");
    orig.state = "reversed";
    orig.stateHistory.push("reversed");
    revResult.transfer.reversalOfTransferId = orig.id;

    return revResult;
  }

  getTransfer(tenantId: string, transferId: string): ConsistentTransferRecord | null {
    const t = this.transfers.get(transferId);
    if (!t || t.tenantId !== tenantId) return null;
    return { ...t, stateHistory: [...t.stateHistory] };
  }

  listWallets(tenantId: string) {
    return Array.from(this.wallets.values())
      .filter((w) => w.tenantId === tenantId)
      .map((w) => ({
        id: w.id,
        tenantId: w.tenantId,
        ownerId: w.ownerId,
        name: w.name,
        currency: w.currency,
        balance: formatMoneyScaled(w.balanceScaled),
        held: formatMoneyScaled(w.heldScaled),
        available: formatMoneyScaled(w.balanceScaled - w.heldScaled),
        status: w.status,
        version: w.version,
      }));
  }

  listAuditLogs(tenantId: string): readonly ConsistencyAuditRecord[] {
    return Object.freeze(this.auditLogs.filter((a) => a.tenantId === tenantId));
  }

  getLedgerSumBalance(): { debits: string; credits: string; balanced: boolean } {
    let debits = 0n;
    let credits = 0n;
    for (const e of this.ledgerEntries) {
      const scaled = parseMoneyScaled(e.amount);
      if (e.entryType === "debit") debits += scaled;
      else credits += scaled;
    }
    return {
      debits: formatMoneyScaled(debits),
      credits: formatMoneyScaled(credits),
      balanced: debits === credits,
    };
  }
}

