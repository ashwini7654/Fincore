import "dotenv/config";
import { postBalancedTransaction } from "../src/db/ledger.service.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool } from "../src/db/pool.js";
import { RagService } from "../src/rag/rag.service.js";

/**
 * Idempotent synthetic seed script for Assessment 03.
 * Uses strictly synthetic accounts, wallets, ledger entries, and policy docs.
 */

async function seed() {
  const pool = createPool();
  try {
    await runMigrations(pool);

    // 1. Synthetic accounts (2 tenants for isolation verification)
    await pool.query(`
      INSERT INTO accounts (id, tenant_id, owner_id, holder_name, email, account_type, status)
      VALUES
        ('acc_sys_alpha', 'tenant_alpha', 'system', 'FinCore Synthetic Clearing', 'clearing@alpha.fincore.example', 'system', 'active'),
        ('acc_alpha_01',  'tenant_alpha', 'usr_alpha_01', 'Aarav Mehta (Synthetic)', 'aarav@alpha.fincore.example', 'personal', 'active'),
        ('acc_alpha_02',  'tenant_alpha', 'usr_alpha_02', 'Maya Patel (Synthetic)', 'maya@alpha.fincore.example', 'personal', 'active'),
        ('acc_beta_01',   'tenant_beta',  'usr_beta_01',  'Liam Brooks (Synthetic)', 'liam@beta.fincore.example', 'business', 'active')
      ON CONFLICT (id) DO NOTHING
    `);

    // 2. Synthetic wallets (NUMERIC(19,4))
    await pool.query(`
      INSERT INTO wallets (id, tenant_id, account_id, wallet_name, currency, account_mask, balance, held_balance, status, is_simulated)
      VALUES
        ('wal_sys_usd_alpha', 'tenant_alpha', 'acc_sys_alpha', 'Synthetic Funding Clearing USD', 'USD', '•••• 0000', 100000.0000, 0.0000, 'active', TRUE),
        ('wal_alpha_usd_01',  'tenant_alpha', 'acc_alpha_01',  'Aarav Operating Wallet',         'USD', '•••• 4821', 0.0000, 0.0000, 'active', TRUE),
        ('wal_alpha_usd_02',  'tenant_alpha', 'acc_alpha_02',  'Maya Operating Wallet',          'USD', '•••• 9012', 0.0000, 0.0000, 'active', TRUE),
        ('wal_beta_usd_01',   'tenant_beta',  'acc_beta_01',   'Beta Treasury Wallet',           'USD', '•••• 7731', 5000.0000, 0.0000, 'active', TRUE)
      ON CONFLICT (id) DO NOTHING
    `);

    // 3. Synthetic beneficiaries
    await pool.query(`
      INSERT INTO beneficiaries (id, tenant_id, account_id, name, institution, account_mask, currency, verified)
      VALUES
        ('ben_alpha_01', 'tenant_alpha', 'acc_alpha_01', 'Maya Patel (Synthetic)', 'Horizon Mock Bank', '•••• 9012', 'USD', TRUE),
        ('ben_beta_01',  'tenant_beta',  'acc_beta_01',  'Demo Clearing Vendor',   'Civic Sandbox CU',  '•••• 3319', 'USD', TRUE)
      ON CONFLICT (id) DO NOTHING
    `);

    // 4. Balanced double-entry transactions (idempotent via idempotency_key)
    await postBalancedTransaction(pool, {
      tenantId: "tenant_alpha",
      reference: "FC-SEED-DEP-001",
      idempotencyKey: "seed:deposit:alpha:001",
      txType: "deposit",
      currency: "USD",
      description: "Initial synthetic payroll funding",
      createdBy: "system",
      actorRole: "platform_admin",
      correlationId: "seed-corr-001",
      allowOverdraftWalletIds: ["wal_sys_usd_alpha"],
      entries: [
        { walletId: "wal_sys_usd_alpha", entryType: "debit", amount: "5000.0000", description: "Clearing outflow" },
        { walletId: "wal_alpha_usd_01", entryType: "credit", amount: "5000.0000", description: "Synthetic deposit credit" },
      ],
    });

    await postBalancedTransaction(pool, {
      tenantId: "tenant_alpha",
      reference: "FC-SEED-TRF-001",
      idempotencyKey: "seed:transfer:alpha:001",
      txType: "transfer",
      currency: "USD",
      description: "Synthetic peer transfer Aarav -> Maya",
      createdBy: "usr_alpha_01",
      actorRole: "customer",
      correlationId: "seed-corr-002",
      entries: [
        { walletId: "wal_alpha_usd_01", entryType: "debit", amount: "750.0000", description: "Peer transfer debit" },
        { walletId: "wal_alpha_usd_02", entryType: "credit", amount: "750.0000", description: "Peer transfer credit" },
      ],
    });

    // 5. Payment intent, hold, settlement, and dispute
    await pool.query(`
      INSERT INTO payment_intents (id, tenant_id, wallet_id, amount, refunded_amount, currency, merchant_name, description, status, idempotency_key)
      VALUES ('pi_seed_001', 'tenant_alpha', 'wal_alpha_usd_01', 189.9900, 0.0000, 'USD', 'CloudStore Demo Merchant', 'Annual cloud storage renewal', 'succeeded', 'seed:pi:001')
      ON CONFLICT (id) DO NOTHING
    `);

    await pool.query(`
      INSERT INTO holds (id, tenant_id, wallet_id, amount, currency, reason, status)
      VALUES ('hld_seed_001', 'tenant_alpha', 'wal_alpha_usd_01', 120.0000, 'USD', 'Utility settlement reservation', 'active')
      ON CONFLICT (id) DO NOTHING
    `);

    await pool.query(`
      INSERT INTO settlements (id, tenant_id, provider_name, provider_batch_id, settlement_date, currency, ledger_count, provider_count, ledger_total, provider_total, difference, status, notes)
      VALUES ('stl_seed_001', 'tenant_alpha', 'StripeTest Mock Processor', 'batch-2026-12-20-alpha', '2026-12-20', 'USD', 2, 2, 5750.0000, 5750.0000, 0.0000, 'matched', 'Seeded balanced batch')
      ON CONFLICT (id) DO NOTHING
    `);

    await pool.query(`
      INSERT INTO disputes (id, tenant_id, wallet_id, payment_intent_id, amount, currency, reason, description, status)
      VALUES ('dsp_seed_001', 'tenant_alpha', 'wal_alpha_usd_01', 'pi_seed_001', 189.9900, 'USD', 'Duplicate charge', 'Synthetic checkout retry created duplicate notification.', 'under_review')
      ON CONFLICT (id) DO NOTHING
    `);

    // 6. AI-ready documents & pgvector chunks
    const rag = new RagService(pool);
    await rag.ingestDocument({
      tenantId: "tenant_alpha",
      sourceRef: "policy://disputes-customer-v1",
      title: "Customer Dispute Filing Policy",
      content:
        "Customers can open a dispute on any simulated payment intent or transfer within 60 days. Duplicate charges and unauthorized transactions are prioritized by the operations team. Reversals always create new balanced ledger entries; posted ledger entries are never modified or deleted.",
      docType: "dispute_guide",
      accessScope: "tenant",
      allowedRoles: ["customer", "support_agent", "ops_analyst", "finance_admin", "platform_admin"],
    });

    await rag.ingestDocument({
      tenantId: "tenant_alpha",
      sourceRef: "runbook://ops-reconciliation-v1",
      title: "Internal Operations Reconciliation Runbook",
      content:
        "CONFIDENTIAL INTERNAL OPS RUNBOOK: When ACH clearing batches show a variance, inspect provider_batch_id and webhook replay logs before escalating to finance_admin. Risk scores are decision support only and never proof of fraud.",
      docType: "ops_runbook",
      accessScope: "role_restricted",
      allowedRoles: ["ops_analyst", "finance_admin", "platform_admin"],
    });

    await rag.ingestDocument({
      tenantId: "tenant_beta",
      sourceRef: "policy://beta-treasury-secret",
      title: "Tenant Beta Private Treasury Policy",
      content:
        "TENANT BETA EXCLUSIVE: Treasury settlement limit is 250000 USD per day with dual approval.",
      docType: "policy",
      accessScope: "tenant",
      allowedRoles: ["customer", "ops_analyst", "finance_admin", "platform_admin"],
    });

    console.log("[seed] Completed idempotent synthetic ledger + pgvector seed.");
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("[seed] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
