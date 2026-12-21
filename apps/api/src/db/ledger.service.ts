import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  addDecimals,
  parseDecimalToScaled,
  subtractDecimals,
} from "./decimal.js";

export type CurrencyCode = "USD" | "EUR" | "GBP";
export type TxType =
  | "deposit"
  | "transfer"
  | "payment"
  | "refund"
  | "reversal"
  | "fee"
  | "settlement";

export interface LedgerEntryInput {
  walletId: string;
  entryType: "debit" | "credit";
  amount: string; // Exact decimal string matching NUMERIC(19, 4), e.g. "125.5000"
  description: string;
}

export interface PostTransactionInput {
  tenantId: string;
  reference: string;
  idempotencyKey?: string;
  txType: TxType;
  currency: CurrencyCode;
  description: string;
  createdBy: string;
  actorRole: string;
  correlationId: string;
  entries: LedgerEntryInput[];
  reversalOfTxId?: string;
  allowOverdraftWalletIds?: string[]; // e.g., system clearing/funding accounts
}

export interface PostedTransactionResult {
  transactionId: string;
  reference: string;
  status: "posted";
  reusedIdempotent: boolean;
}

/**
 * Posts a balanced double-entry transaction atomically inside PostgreSQL:
 * - Deduplicates idempotent requests via UNIQUE idempotency_key
 * - Locks all involved wallets in sorted ID order (`FOR UPDATE`) to prevent deadlocks
 * - Performs all balance arithmetic using BigInt scaled decimals (never IEEE-754 floats)
 * - Writes immutable ledger_entries + append-only audit_logs in the same DB transaction
 * - PostgreSQL deferred trigger re-verifies SUM(debits) = SUM(credits) at COMMIT time
 */
export async function postBalancedTransaction(
  pool: pg.Pool,
  input: PostTransactionInput
): Promise<PostedTransactionResult> {
  if (input.entries.length < 2) {
    throw new Error("Double-entry transaction requires at least 2 entries.");
  }

  let totalDebits = 0n;
  let totalCredits = 0n;
  for (const entry of input.entries) {
    const scaled = parseDecimalToScaled(entry.amount);
    if (scaled <= 0n) {
      throw new Error("Ledger entry amount must be strictly positive.");
    }
    if (entry.entryType === "debit") totalDebits += scaled;
    else totalCredits += scaled;
  }

  if (totalDebits !== totalCredits) {
    throw new Error(
      `Unbalanced transaction: debits (${totalDebits}) do not equal credits (${totalCredits}).`
    );
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (input.idempotencyKey) {
      const existing = await client.query<{ id: string; reference: string; status: string }>(
        "SELECT id, reference, status FROM transactions WHERE idempotency_key = $1",
        [input.idempotencyKey]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        await client.query("COMMIT");
        return {
          transactionId: existing.rows[0].id,
          reference: existing.rows[0].reference,
          status: "posted",
          reusedIdempotent: true,
        };
      }
    }

    // Lock wallets in deterministic sorted order to prevent deadlocks under concurrency
    const uniqueWalletIds = Array.from(
      new Set(input.entries.map((e) => e.walletId))
    ).sort();

    const lockedWallets = new Map<
      string,
      { balance: string; held_balance: string; currency: string; status: string; tenant_id: string }
    >();

    for (const walletId of uniqueWalletIds) {
      const res = await client.query<{
        id: string;
        tenant_id: string;
        currency: string;
        balance: string;
        held_balance: string;
        status: string;
      }>(
        `SELECT id, tenant_id, currency, balance::text, held_balance::text, status
         FROM wallets
         WHERE id = $1
         FOR UPDATE`,
        [walletId]
      );

      if (res.rowCount === 0) {
        throw new Error(`Wallet not found: ${walletId}`);
      }
      const w = res.rows[0];
      if (w.tenant_id !== input.tenantId) {
        throw new Error(`Cross-tenant wallet access denied: ${walletId}`);
      }
      if (w.currency !== input.currency) {
        throw new Error(`Currency mismatch on wallet ${walletId}: expected ${input.currency}`);
      }
      if (w.status !== "active") {
        throw new Error(`Wallet ${walletId} is not active (status=${w.status})`);
      }
      lockedWallets.set(walletId, w);
    }

    // Compute exact new balances
    const netBalance = new Map<string, string>();
    for (const [id, w] of lockedWallets.entries()) {
      netBalance.set(id, w.balance);
    }

    for (const entry of input.entries) {
      const current = netBalance.get(entry.walletId)!;
      const next =
        entry.entryType === "credit"
          ? addDecimals(current, entry.amount)
          : subtractDecimals(current, entry.amount);
      netBalance.set(entry.walletId, next);
    }

    const overdraftSet = new Set(input.allowOverdraftWalletIds ?? []);
    for (const [walletId, newBalance] of netBalance.entries()) {
      const newScaled = parseDecimalToScaled(newBalance);
      const heldScaled = parseDecimalToScaled(
        lockedWallets.get(walletId)!.held_balance
      );
      if (!overdraftSet.has(walletId) && newScaled < 0n) {
        throw new Error(`Insufficient funds in wallet ${walletId}`);
      }
      if (!overdraftSet.has(walletId) && newScaled < heldScaled) {
        throw new Error(`Insufficient available balance (held funds) in wallet ${walletId}`);
      }
    }

    const txId = `tx_${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    await client.query(
      `INSERT INTO transactions
         (id, tenant_id, reference, idempotency_key, tx_type, status, currency, description, reversal_of_tx_id, created_by, created_at, posted_at)
       VALUES ($1,$2,$3,$4,$5,'posted',$6,$7,$8,$9,$10,$10)`,
      [
        txId,
        input.tenantId,
        input.reference,
        input.idempotencyKey ?? null,
        input.txType,
        input.currency,
        input.description,
        input.reversalOfTxId ?? null,
        input.createdBy,
        now,
      ]
    );

    for (const entry of input.entries) {
      await client.query(
        `INSERT INTO ledger_entries
           (id, tenant_id, transaction_id, wallet_id, entry_type, amount, currency, description, created_at)
         VALUES ($1,$2,$3,$4,$5,$6::numeric(19,4),$7,$8,$9)`,
        [
          `le_${randomUUID().slice(0, 12)}`,
          input.tenantId,
          txId,
          entry.walletId,
          entry.entryType,
          entry.amount,
          input.currency,
          entry.description,
          now,
        ]
      );
    }

    for (const [walletId, newBalance] of netBalance.entries()) {
      await client.query(
        `UPDATE wallets
         SET balance = $2::numeric(19,4),
             version = version + 1,
             updated_at = $3
         WHERE id = $1`,
        [walletId, newBalance, now]
      );
    }

    await client.query(
      `INSERT INTO audit_logs
         (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, correlation_id, metadata, created_at)
       VALUES ($1,$2,$3,$4,$5,'transaction',$6,$7,$8::jsonb,$9)`,
      [
        `aud_${randomUUID().slice(0, 12)}`,
        input.tenantId,
        input.createdBy,
        input.actorRole,
        input.reversalOfTxId ? "TRANSACTION_REVERSED" : "TRANSACTION_POSTED",
        txId,
        input.correlationId,
        JSON.stringify({
          reference: input.reference,
          txType: input.txType,
          currency: input.currency,
          entryCount: input.entries.length,
        }),
        now,
      ]
    );

    await client.query("COMMIT");
    return {
      transactionId: txId,
      reference: input.reference,
      status: "posted",
      reusedIdempotent: false,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Reverses a posted transaction by creating immutable opposing ledger entries.
 * Original ledger entries are NEVER updated or deleted.
 */
export async function reversePostedTransaction(
  pool: pg.Pool,
  params: {
    tenantId: string;
    originalTransactionId: string;
    reason: string;
    actorId: string;
    actorRole: string;
    correlationId: string;
  }
): Promise<PostedTransactionResult> {
  const txRes = await pool.query<{
    id: string;
    reference: string;
    currency: CurrencyCode;
    status: string;
    tenant_id: string;
  }>(
    `SELECT id, reference, currency, status, tenant_id
     FROM transactions
     WHERE id = $1`,
    [params.originalTransactionId]
  );

  if (txRes.rowCount === 0) {
    throw new Error(`Original transaction not found: ${params.originalTransactionId}`);
  }
  const orig = txRes.rows[0];
  if (orig.tenant_id !== params.tenantId) {
    throw new Error("Cross-tenant reversal forbidden.");
  }
  if (orig.status !== "posted") {
    throw new Error(`Cannot reverse transaction in status=${orig.status}`);
  }

  const entriesRes = await pool.query<{
    wallet_id: string;
    entry_type: "debit" | "credit";
    amount: string;
  }>(
    `SELECT wallet_id, entry_type, amount::text
     FROM ledger_entries
     WHERE transaction_id = $1`,
    [orig.id]
  );

  const invertedEntries: LedgerEntryInput[] = entriesRes.rows.map((e) => ({
    walletId: e.wallet_id,
    entryType: e.entry_type === "debit" ? "credit" : "debit",
    amount: e.amount,
    description: `Reversal of ${orig.reference}: ${params.reason}`,
  }));

  const posted = await postBalancedTransaction(pool, {
    tenantId: params.tenantId,
    reference: `REV-${orig.reference}-${randomUUID().slice(0, 4).toUpperCase()}`,
    idempotencyKey: `rev:${orig.id}`,
    txType: "reversal",
    currency: orig.currency,
    description: `Reversal: ${params.reason}`,
    createdBy: params.actorId,
    actorRole: params.actorRole,
    correlationId: params.correlationId,
    entries: invertedEntries,
    reversalOfTxId: orig.id,
  });

  await pool.query(
    `UPDATE transactions SET status = 'reversed' WHERE id = $1 AND status = 'posted'`,
    [orig.id]
  );

  return posted;
}

