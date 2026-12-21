import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDecimals, subtractDecimals } from "../src/db/decimal.js";
import {
  postBalancedTransaction,
  reversePostedTransaction,
} from "../src/db/ledger.service.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";

const pool = createPool();
const TENANT = "tenant_test_ledger";
const ACC_A = `acc_ta_${randomUUID().slice(0, 6)}`;
const ACC_B = `acc_tb_${randomUUID().slice(0, 6)}`;
const WAL_A = `wal_ta_${randomUUID().slice(0, 6)}`;
const WAL_B = `wal_tb_${randomUUID().slice(0, 6)}`;
const WAL_OTHER_TENANT = `wal_ot_${randomUUID().slice(0, 6)}`;
const ACC_OTHER_TENANT = `acc_ot_${randomUUID().slice(0, 6)}`;

describe("Double-entry ledger database (PostgreSQL)", () => {
  beforeAll(async () => {
    await runMigrations(pool);
    await pool.query(
      `INSERT INTO accounts (id, tenant_id, owner_id, holder_name, email, account_type)
       VALUES
         ($1, $4, 'u1', 'Ledger Test A', $5, 'personal'),
         ($2, $4, 'u2', 'Ledger Test B', $6, 'personal'),
         ($3, 'tenant_other_x', 'u3', 'Other Tenant', $7, 'business')`,
      [
        ACC_A,
        ACC_B,
        ACC_OTHER_TENANT,
        TENANT,
        `${ACC_A}@example.invalid`,
        `${ACC_B}@example.invalid`,
        `${ACC_OTHER_TENANT}@example.invalid`,
      ]
    );
    await pool.query(
      `INSERT INTO wallets (id, tenant_id, account_id, wallet_name, currency, account_mask, balance, held_balance, status, is_simulated)
       VALUES
         ($1, $4, $5, 'Wallet A', 'USD', '•••• 1111', 1000.0000, 100.0000, 'active', TRUE),
         ($2, $4, $6, 'Wallet B', 'USD', '•••• 2222', 200.0000, 0.0000, 'active', TRUE),
         ($3, 'tenant_other_x', $7, 'Other Tenant Wallet', 'USD', '•••• 9999', 500.0000, 0.0000, 'active', TRUE)`,
      [WAL_A, WAL_B, WAL_OTHER_TENANT, TENANT, ACC_A, ACC_B, ACC_OTHER_TENANT]
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("performs exact DECIMAL arithmetic without floating-point drift", () => {
    expect(addDecimals("0.10", "0.20")).toBe("0.3000");
    expect(subtractDecimals("100.0000", "0.0001")).toBe("99.9999");
  });

  it("posts a balanced double-entry transfer and enforces idempotency", async () => {
    const idemKey = `idem-${randomUUID()}`;
    const ref = `FC-TEST-${randomUUID().slice(0, 8).toUpperCase()}`;

    const first = await postBalancedTransaction(pool, {
      tenantId: TENANT,
      reference: ref,
      idempotencyKey: idemKey,
      txType: "transfer",
      currency: "USD",
      description: "Balanced transfer A -> B",
      createdBy: "u1",
      actorRole: "customer",
      correlationId: `corr-${randomUUID().slice(0, 8)}`,
      entries: [
        { walletId: WAL_A, entryType: "debit", amount: "150.2500", description: "Debit A" },
        { walletId: WAL_B, entryType: "credit", amount: "150.2500", description: "Credit B" },
      ],
    });
    expect(first.reusedIdempotent).toBe(false);

    const replay = await postBalancedTransaction(pool, {
      tenantId: TENANT,
      reference: `${ref}-REPLAY`,
      idempotencyKey: idemKey,
      txType: "transfer",
      currency: "USD",
      description: "Idempotent retry",
      createdBy: "u1",
      actorRole: "customer",
      correlationId: `corr-${randomUUID().slice(0, 8)}`,
      entries: [
        { walletId: WAL_A, entryType: "debit", amount: "150.2500", description: "Debit A" },
        { walletId: WAL_B, entryType: "credit", amount: "150.2500", description: "Credit B" },
      ],
    });
    expect(replay.reusedIdempotent).toBe(true);
    expect(replay.transactionId).toBe(first.transactionId);

    const sumRes = await pool.query<{ debits: string; credits: string }>(
      `SELECT
         SUM(CASE WHEN entry_type = 'debit' THEN amount ELSE 0 END)::text AS debits,
         SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE 0 END)::text AS credits
       FROM ledger_entries WHERE transaction_id = $1`,
      [first.transactionId]
    );
    expect(sumRes.rows[0].debits).toBe("150.2500");
    expect(sumRes.rows[0].credits).toBe("150.2500");
  });

  it("enforces immutability triggers (forbids UPDATE/DELETE on ledger_entries & audit_logs)", async () => {
    const entryRes = await pool.query<{ id: string }>(
      `SELECT id FROM ledger_entries WHERE wallet_id = $1 LIMIT 1`,
      [WAL_A]
    );
    const entryId = entryRes.rows[0].id;

    await expect(
      pool.query(`UPDATE ledger_entries SET amount = 9999.0000 WHERE id = $1`, [entryId])
    ).rejects.toThrow(/immutable/i);

    await expect(
      pool.query(`DELETE FROM ledger_entries WHERE id = $1`, [entryId])
    ).rejects.toThrow(/immutable/i);

    const auditRes = await pool.query<{ id: string }>(
      `SELECT id FROM audit_logs WHERE tenant_id = $1 LIMIT 1`,
      [TENANT]
    );
    await expect(
      pool.query(`DELETE FROM audit_logs WHERE id = $1`, [auditRes.rows[0].id])
    ).rejects.toThrow(/immutable/i);
  });

  it("blocks unbalanced transactions directly at PostgreSQL COMMIT via deferred trigger", async () => {
    const client = await pool.connect();
    const txId = `tx_unbal_${randomUUID().slice(0, 8)}`;
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO transactions (id, tenant_id, reference, tx_type, status, currency, description, created_by)
         VALUES ($1,$2,$3,'transfer','posted','USD','Unbalanced test','u1')`,
        [txId, TENANT, `UNBAL-${txId}`]
      );
      await client.query(
        `INSERT INTO ledger_entries (id, tenant_id, transaction_id, wallet_id, entry_type, amount, currency, description)
         VALUES
           ($1,$2,$3,$4,'debit',50.0000,'USD','Debit 50'),
           ($5,$2,$3,$6,'credit',49.0000,'USD','Credit 49')`,
        [`le_${randomUUID().slice(0, 8)}`, TENANT, txId, WAL_A, `le_${randomUUID().slice(0, 8)}`, WAL_B]
      );
      await expect(client.query("COMMIT")).rejects.toThrow(/unbalanced/i);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("rejects CHECK violations, cross-tenant wallet access, and insufficient available funds", async () => {
    // Negative wallet balance CHECK constraint
    await expect(
      pool.query(`UPDATE wallets SET balance = -1.0000 WHERE id = $1`, [WAL_A])
    ).rejects.toThrow();

    // Cross-tenant boundary
    await expect(
      postBalancedTransaction(pool, {
        tenantId: TENANT,
        reference: `FC-X-${randomUUID().slice(0, 6)}`,
        txType: "transfer",
        currency: "USD",
        description: "Cross tenant attempt",
        createdBy: "u1",
        actorRole: "customer",
        correlationId: "corr-cross",
        entries: [
          { walletId: WAL_A, entryType: "debit", amount: "10.0000", description: "Debit A" },
          { walletId: WAL_OTHER_TENANT, entryType: "credit", amount: "10.0000", description: "Credit other" },
        ],
      })
    ).rejects.toThrow(/cross-tenant/i);

    // Held funds boundary (WAL_A has balance 849.7500, held 100.0000 -> available 749.7500)
    await expect(
      postBalancedTransaction(pool, {
        tenantId: TENANT,
        reference: `FC-HOLD-${randomUUID().slice(0, 6)}`,
        txType: "transfer",
        currency: "USD",
        description: "Exceeds available balance",
        createdBy: "u1",
        actorRole: "customer",
        correlationId: "corr-hold",
        entries: [
          { walletId: WAL_A, entryType: "debit", amount: "800.0000", description: "Debit A" },
          { walletId: WAL_B, entryType: "credit", amount: "800.0000", description: "Credit B" },
        ],
      })
    ).rejects.toThrow(/held funds|insufficient/i);
  });

  it("reverses a posted transaction via counter-entries and stays safe under concurrent transfers", async () => {
    const orig = await postBalancedTransaction(pool, {
      tenantId: TENANT,
      reference: `FC-REV-${randomUUID().slice(0, 6)}`,
      txType: "transfer",
      currency: "USD",
      description: "To be reversed",
      createdBy: "u1",
      actorRole: "customer",
      correlationId: "corr-rev-1",
      entries: [
        { walletId: WAL_A, entryType: "debit", amount: "25.0000", description: "Debit A" },
        { walletId: WAL_B, entryType: "credit", amount: "25.0000", description: "Credit B" },
      ],
    });

    const rev = await reversePostedTransaction(pool, {
      tenantId: TENANT,
      originalTransactionId: orig.transactionId,
      reason: "Customer cancellation",
      actorId: "ops_1",
      actorRole: "ops_analyst",
      correlationId: "corr-rev-2",
    });
    expect(rev.status).toBe("posted");

    // Concurrent race: 5 simultaneous $200 debits from WAL_A (available ~749.75 -> max 3 succeed)
    const attempts = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        postBalancedTransaction(pool, {
          tenantId: TENANT,
          reference: `FC-RACE-${randomUUID().slice(0, 6)}-${i}`,
          txType: "transfer",
          currency: "USD",
          description: `Race attempt ${i}`,
          createdBy: "u1",
          actorRole: "customer",
          correlationId: `corr-race-${i}`,
          entries: [
            { walletId: WAL_A, entryType: "debit", amount: "200.0000", description: "Race debit" },
            { walletId: WAL_B, entryType: "credit", amount: "200.0000", description: "Race credit" },
          ],
        })
      )
    );
    const succeeded = attempts.filter((a) => a.status === "fulfilled").length;
    const failed = attempts.filter((a) => a.status === "rejected").length;
    expect(succeeded).toBe(3);
    expect(failed).toBe(2);

    const balRes = await pool.query<{ balance: string; held_balance: string }>(
      `SELECT balance::text, held_balance::text FROM wallets WHERE id = $1`,
      [WAL_A]
    );
    expect(Number(balRes.rows[0].balance)).toBeGreaterThanOrEqual(
      Number(balRes.rows[0].held_balance)
    );
  });
});

