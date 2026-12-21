import type pg from "pg";
import type {
  Account,
  AiRunMetadata,
  Beneficiary,
  Dispute,
  PaymentIntent,
  Refund,
  Reversal,
  Statement,
  Transfer,
  Wallet,
} from "../domain/types.js";
import type { FinCoreRepository } from "./fincore.repository.js";

/**
 * Exact integer-cents <-> NUMERIC(19,4) string converters.
 * Avoids binary floating-point rounding drift entirely.
 */
export function centsToDecimal(cents: number): string {
  const safe = Math.trunc(cents);
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}00`;
}

export function decimalToCents(value: string | number): number {
  const raw = String(value).trim();
  const match = raw.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new Error(`Invalid NUMERIC(19,4) value from database: "${raw}"`);
  }
  const sign = match[1] ? -1 : 1;
  const whole = Number.parseInt(match[2], 10);
  const fracPadded = (match[3] ?? "").padEnd(2, "0").slice(0, 2);
  const frac = Number.parseInt(fracPadded, 10);
  return sign * (whole * 100 + frac);
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapAccount(row: Record<string, unknown>): Account {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    holderName: String(row.holder_name),
    email: String(row.email),
    type: row.account_type === "business" ? "business" : "personal",
    status: row.status as Account["status"],
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapWallet(row: Record<string, unknown>): Wallet {
  const balanceCents = decimalToCents(row.balance as string | number);
  const heldCents = decimalToCents(row.held_balance as string | number);
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    name: String(row.wallet_name),
    currency: String(row.currency).trim() as Wallet["currency"],
    accountMask: String(row.account_mask),
    balanceCents,
    heldCents,
    availableCents: balanceCents - heldCents,
    status: row.status === "frozen" ? "frozen" : "active",
    isSimulated: true,
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapBeneficiary(row: Record<string, unknown>): Beneficiary {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    name: String(row.name),
    institution: String(row.institution),
    accountMask: String(row.account_mask),
    currency: String(row.currency).trim() as Beneficiary["currency"],
    verified: Boolean(row.verified),
    createdAt: toIso(row.created_at as Date | string),
  };
}

function mapTransfer(row: Record<string, unknown>): Transfer {
  return {
    id: String(row.id),
    reference: String(row.reference),
    sourceWalletId: String(row.source_wallet_id),
    beneficiaryId: String(row.beneficiary_id),
    amountCents: decimalToCents(row.amount as string | number),
    currency: String(row.currency).trim() as Transfer["currency"],
    description: String(row.description),
    status: row.status as Transfer["status"],
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    failureReason: row.failure_reason ? String(row.failure_reason) : undefined,
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapPaymentIntent(row: Record<string, unknown>): PaymentIntent {
  return {
    id: String(row.id),
    walletId: String(row.wallet_id),
    amountCents: decimalToCents(row.amount as string | number),
    currency: String(row.currency).trim() as PaymentIntent["currency"],
    merchantName: String(row.merchant_name),
    description: String(row.description),
    status: row.status as PaymentIntent["status"],
    refundedCents: decimalToCents(row.refunded_amount as string | number),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapRefund(row: Record<string, unknown>): Refund {
  return {
    id: String(row.id),
    paymentIntentId: String(row.payment_intent_id),
    walletId: String(row.wallet_id),
    amountCents: decimalToCents(row.amount as string | number),
    currency: String(row.currency).trim() as Refund["currency"],
    reason: String(row.reason),
    status: row.status as Refund["status"],
    createdAt: toIso(row.created_at as Date | string),
  };
}

function mapReversal(row: Record<string, unknown>): Reversal {
  return {
    id: String(row.id),
    transferId: String(row.transfer_id),
    walletId: String(row.wallet_id),
    amountCents: decimalToCents(row.amount as string | number),
    currency: String(row.currency).trim() as Reversal["currency"],
    reason: String(row.reason),
    status: "completed",
    createdAt: toIso(row.created_at as Date | string),
  };
}

function mapDispute(row: Record<string, unknown>): Dispute {
  const referenceId =
    (row.reference_id as string | null) ??
    (row.payment_intent_id as string | null) ??
    (row.transaction_id as string | null) ??
    "";
  return {
    id: String(row.id),
    referenceId,
    walletId: String(row.wallet_id),
    amountCents: decimalToCents(row.amount as string | number),
    currency: String(row.currency).trim() as Dispute["currency"],
    reason: String(row.reason),
    description: String(row.description),
    status: row.status as Dispute["status"],
    resolutionNote: row.resolution_note ? String(row.resolution_note) : undefined,
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapStatement(row: Record<string, unknown>): Statement {
  return {
    id: String(row.id),
    walletId: String(row.wallet_id),
    period: String(row.period),
    currency: String(row.currency).trim() as Statement["currency"],
    openingBalanceCents: decimalToCents(row.opening_balance as string | number),
    totalCreditsCents: decimalToCents(row.total_credits as string | number),
    totalDebitsCents: decimalToCents(row.total_debits as string | number),
    closingBalanceCents: decimalToCents(row.closing_balance as string | number),
    entryCount: Number(row.entry_count),
    generatedAt: toIso(row.generated_at as Date | string),
  };
}

function mapAiRun(row: Record<string, unknown>): AiRunMetadata {
  return {
    id: String(row.id),
    correlationId: String(row.correlation_id),
    promptId: String(row.prompt_id),
    promptVersion: String(row.prompt_version),
    provider: String(row.provider),
    model: String(row.model),
    outcome: row.outcome as AiRunMetadata["outcome"],
    attempts: Number(row.attempts),
    latencyMs: Number(row.latency_ms),
    tokenUsage: {
      promptTokens: Number(row.prompt_tokens),
      completionTokens: Number(row.completion_tokens),
      totalTokens: Number(row.total_tokens),
    },
    usedFallback: Boolean(row.used_fallback),
    errorCode: row.error_code ? String(row.error_code) : undefined,
    promptCharCount: Number(row.prompt_char_count),
    role: row.actor_role as AiRunMetadata["role"],
    createdAt: toIso(row.created_at as Date | string),
  };
}

export class PostgresFinCoreRepository implements FinCoreRepository {
  constructor(
    private readonly pool: pg.Pool,
    private readonly defaultTenantId = "tenant_alpha"
  ) {}

  // ── Accounts ────────────────────────────────────────────────────────────────
  async listAccounts(filter?: {
    status?: Account["status"];
    type?: Account["type"];
  }): Promise<Account[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.status) {
      params.push(filter.status);
      conds.push(`status = $${params.length}`);
    }
    if (filter?.type) {
      params.push(filter.type);
      conds.push(`account_type = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM accounts ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapAccount);
  }

  async getAccountById(id: string): Promise<Account | null> {
    const res = await this.pool.query("SELECT * FROM accounts WHERE id = $1", [id]);
    return res.rows[0] ? mapAccount(res.rows[0]) : null;
  }

  async createAccount(account: Account): Promise<Account> {
    const res = await this.pool.query(
      `INSERT INTO accounts (id, tenant_id, owner_id, holder_name, email, account_type, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        account.id,
        this.defaultTenantId,
        account.ownerId,
        account.holderName,
        account.email,
        account.type,
        account.status,
        account.createdAt,
        account.updatedAt,
      ]
    );
    return mapAccount(res.rows[0]);
  }

  async updateAccount(
    id: string,
    patch: Partial<Pick<Account, "status" | "holderName" | "updatedAt">>
  ): Promise<Account | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.holderName !== undefined) {
      params.push(patch.holderName);
      sets.push(`holder_name = $${params.length}`);
    }
    if (patch.updatedAt !== undefined) {
      params.push(patch.updatedAt);
      sets.push(`updated_at = $${params.length}`);
    }
    if (sets.length === 0) return this.getAccountById(id);
    params.push(id);
    const res = await this.pool.query(
      `UPDATE accounts SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    return res.rows[0] ? mapAccount(res.rows[0]) : null;
  }

  // ── Wallets ─────────────────────────────────────────────────────────────────
  async listWallets(filter?: {
    accountId?: string;
    currency?: Wallet["currency"];
    status?: Wallet["status"];
  }): Promise<Wallet[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.accountId) {
      params.push(filter.accountId);
      conds.push(`account_id = $${params.length}`);
    }
    if (filter?.currency) {
      params.push(filter.currency);
      conds.push(`currency = $${params.length}`);
    }
    if (filter?.status) {
      params.push(filter.status);
      conds.push(`status = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM wallets ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapWallet);
  }

  async getWalletById(id: string): Promise<Wallet | null> {
    const res = await this.pool.query("SELECT * FROM wallets WHERE id = $1", [id]);
    return res.rows[0] ? mapWallet(res.rows[0]) : null;
  }

  async createWallet(wallet: Wallet): Promise<Wallet> {
    const res = await this.pool.query(
      `INSERT INTO wallets (id, tenant_id, account_id, wallet_name, currency, account_mask, balance, held_balance, status, is_simulated, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11)
       RETURNING *`,
      [
        wallet.id,
        this.defaultTenantId,
        wallet.accountId,
        wallet.name,
        wallet.currency,
        wallet.accountMask,
        centsToDecimal(wallet.balanceCents),
        centsToDecimal(wallet.heldCents),
        wallet.status,
        wallet.createdAt,
        wallet.updatedAt,
      ]
    );
    return mapWallet(res.rows[0]);
  }

  async updateWallet(id: string, patch: Partial<Wallet>): Promise<Wallet | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.name !== undefined) {
      params.push(patch.name);
      sets.push(`wallet_name = $${params.length}`);
    }
    if (patch.balanceCents !== undefined) {
      params.push(centsToDecimal(patch.balanceCents));
      sets.push(`balance = $${params.length}`);
    }
    if (patch.heldCents !== undefined) {
      params.push(centsToDecimal(patch.heldCents));
      sets.push(`held_balance = $${params.length}`);
    }
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.updatedAt !== undefined) {
      params.push(patch.updatedAt);
      sets.push(`updated_at = $${params.length}`);
    }
    if (sets.length === 0) return this.getWalletById(id);
    sets.push(`version = version + 1`);
    params.push(id);
    const res = await this.pool.query(
      `UPDATE wallets SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    return res.rows[0] ? mapWallet(res.rows[0]) : null;
  }

  // ── Beneficiaries ───────────────────────────────────────────────────────────
  async listBeneficiaries(filter?: {
    accountId?: string;
    currency?: Beneficiary["currency"];
  }): Promise<Beneficiary[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.accountId) {
      params.push(filter.accountId);
      conds.push(`account_id = $${params.length}`);
    }
    if (filter?.currency) {
      params.push(filter.currency);
      conds.push(`currency = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM beneficiaries ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapBeneficiary);
  }

  async getBeneficiaryById(id: string): Promise<Beneficiary | null> {
    const res = await this.pool.query("SELECT * FROM beneficiaries WHERE id = $1", [id]);
    return res.rows[0] ? mapBeneficiary(res.rows[0]) : null;
  }

  async createBeneficiary(beneficiary: Beneficiary): Promise<Beneficiary> {
    const res = await this.pool.query(
      `INSERT INTO beneficiaries (id, tenant_id, account_id, name, institution, account_mask, currency, verified, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        beneficiary.id,
        this.defaultTenantId,
        beneficiary.accountId,
        beneficiary.name,
        beneficiary.institution,
        beneficiary.accountMask,
        beneficiary.currency,
        beneficiary.verified,
        beneficiary.createdAt,
      ]
    );
    return mapBeneficiary(res.rows[0]);
  }

  async deleteBeneficiary(id: string): Promise<boolean> {
    const res = await this.pool.query("DELETE FROM beneficiaries WHERE id = $1", [id]);
    return (res.rowCount ?? 0) > 0;
  }

  // ── Transfers ───────────────────────────────────────────────────────────────
  async listTransfers(filter?: {
    sourceWalletId?: string;
    status?: Transfer["status"];
  }): Promise<Transfer[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.sourceWalletId) {
      params.push(filter.sourceWalletId);
      conds.push(`source_wallet_id = $${params.length}`);
    }
    if (filter?.status) {
      params.push(filter.status);
      conds.push(`status = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM transfers ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapTransfer);
  }

  async getTransferById(id: string): Promise<Transfer | null> {
    const res = await this.pool.query("SELECT * FROM transfers WHERE id = $1", [id]);
    return res.rows[0] ? mapTransfer(res.rows[0]) : null;
  }

  async getTransferByIdempotencyKey(key: string): Promise<Transfer | null> {
    const res = await this.pool.query(
      "SELECT * FROM transfers WHERE idempotency_key = $1",
      [key]
    );
    return res.rows[0] ? mapTransfer(res.rows[0]) : null;
  }

  async createTransfer(transfer: Transfer): Promise<Transfer> {
    const res = await this.pool.query(
      `INSERT INTO transfers (id, tenant_id, reference, source_wallet_id, beneficiary_id, amount, currency, description, status, idempotency_key, failure_reason, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        transfer.id,
        this.defaultTenantId,
        transfer.reference,
        transfer.sourceWalletId,
        transfer.beneficiaryId,
        centsToDecimal(transfer.amountCents),
        transfer.currency,
        transfer.description,
        transfer.status,
        transfer.idempotencyKey ?? null,
        transfer.failureReason ?? null,
        transfer.createdAt,
        transfer.updatedAt,
      ]
    );
    return mapTransfer(res.rows[0]);
  }

  async updateTransfer(id: string, patch: Partial<Transfer>): Promise<Transfer | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.failureReason !== undefined) {
      params.push(patch.failureReason);
      sets.push(`failure_reason = $${params.length}`);
    }
    if (patch.updatedAt !== undefined) {
      params.push(patch.updatedAt);
      sets.push(`updated_at = $${params.length}`);
    }
    if (sets.length === 0) return this.getTransferById(id);
    params.push(id);
    const res = await this.pool.query(
      `UPDATE transfers SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    return res.rows[0] ? mapTransfer(res.rows[0]) : null;
  }

  // ── Payment Intents ─────────────────────────────────────────────────────────
  async listPaymentIntents(filter?: {
    walletId?: string;
    status?: PaymentIntent["status"];
  }): Promise<PaymentIntent[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.walletId) {
      params.push(filter.walletId);
      conds.push(`wallet_id = $${params.length}`);
    }
    if (filter?.status) {
      params.push(filter.status);
      conds.push(`status = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM payment_intents ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapPaymentIntent);
  }

  async getPaymentIntentById(id: string): Promise<PaymentIntent | null> {
    const res = await this.pool.query("SELECT * FROM payment_intents WHERE id = $1", [id]);
    return res.rows[0] ? mapPaymentIntent(res.rows[0]) : null;
  }

  async getPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null> {
    const res = await this.pool.query(
      "SELECT * FROM payment_intents WHERE idempotency_key = $1",
      [key]
    );
    return res.rows[0] ? mapPaymentIntent(res.rows[0]) : null;
  }

  async createPaymentIntent(intent: PaymentIntent): Promise<PaymentIntent> {
    const res = await this.pool.query(
      `INSERT INTO payment_intents (id, tenant_id, wallet_id, amount, refunded_amount, currency, merchant_name, description, status, idempotency_key, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        intent.id,
        this.defaultTenantId,
        intent.walletId,
        centsToDecimal(intent.amountCents),
        centsToDecimal(intent.refundedCents),
        intent.currency,
        intent.merchantName,
        intent.description,
        intent.status,
        intent.idempotencyKey ?? null,
        intent.createdAt,
        intent.updatedAt,
      ]
    );
    return mapPaymentIntent(res.rows[0]);
  }

  async updatePaymentIntent(
    id: string,
    patch: Partial<PaymentIntent>
  ): Promise<PaymentIntent | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.refundedCents !== undefined) {
      params.push(centsToDecimal(patch.refundedCents));
      sets.push(`refunded_amount = $${params.length}`);
    }
    if (patch.updatedAt !== undefined) {
      params.push(patch.updatedAt);
      sets.push(`updated_at = $${params.length}`);
    }
    if (sets.length === 0) return this.getPaymentIntentById(id);
    params.push(id);
    const res = await this.pool.query(
      `UPDATE payment_intents SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    return res.rows[0] ? mapPaymentIntent(res.rows[0]) : null;
  }

  // ── Refunds ─────────────────────────────────────────────────────────────────
  async listRefunds(filter?: {
    paymentIntentId?: string;
    walletId?: string;
  }): Promise<Refund[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.paymentIntentId) {
      params.push(filter.paymentIntentId);
      conds.push(`payment_intent_id = $${params.length}`);
    }
    if (filter?.walletId) {
      params.push(filter.walletId);
      conds.push(`wallet_id = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM refunds ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapRefund);
  }

  async getRefundById(id: string): Promise<Refund | null> {
    const res = await this.pool.query("SELECT * FROM refunds WHERE id = $1", [id]);
    return res.rows[0] ? mapRefund(res.rows[0]) : null;
  }

  async createRefund(refund: Refund): Promise<Refund> {
    const res = await this.pool.query(
      `INSERT INTO refunds (id, tenant_id, payment_intent_id, wallet_id, amount, currency, reason, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        refund.id,
        this.defaultTenantId,
        refund.paymentIntentId,
        refund.walletId,
        centsToDecimal(refund.amountCents),
        refund.currency,
        refund.reason,
        refund.status,
        refund.createdAt,
      ]
    );
    return mapRefund(res.rows[0]);
  }

  // ── Reversals ───────────────────────────────────────────────────────────────
  async listReversals(filter?: {
    transferId?: string;
    walletId?: string;
  }): Promise<Reversal[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.transferId) {
      params.push(filter.transferId);
      conds.push(`transfer_id = $${params.length}`);
    }
    if (filter?.walletId) {
      params.push(filter.walletId);
      conds.push(`wallet_id = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM reversals ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapReversal);
  }

  async getReversalById(id: string): Promise<Reversal | null> {
    const res = await this.pool.query("SELECT * FROM reversals WHERE id = $1", [id]);
    return res.rows[0] ? mapReversal(res.rows[0]) : null;
  }

  async getReversalByTransferId(transferId: string): Promise<Reversal | null> {
    const res = await this.pool.query(
      "SELECT * FROM reversals WHERE transfer_id = $1",
      [transferId]
    );
    return res.rows[0] ? mapReversal(res.rows[0]) : null;
  }

  async createReversal(reversal: Reversal): Promise<Reversal> {
    const res = await this.pool.query(
      `INSERT INTO reversals (id, tenant_id, transfer_id, wallet_id, amount, currency, reason, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        reversal.id,
        this.defaultTenantId,
        reversal.transferId,
        reversal.walletId,
        centsToDecimal(reversal.amountCents),
        reversal.currency,
        reversal.reason,
        reversal.status,
        reversal.createdAt,
      ]
    );
    return mapReversal(res.rows[0]);
  }

  // ── Disputes ────────────────────────────────────────────────────────────────
  async listDisputes(filter?: {
    walletId?: string;
    status?: Dispute["status"];
  }): Promise<Dispute[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.walletId) {
      params.push(filter.walletId);
      conds.push(`wallet_id = $${params.length}`);
    }
    if (filter?.status) {
      params.push(filter.status);
      conds.push(`status = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM disputes ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapDispute);
  }

  async getDisputeById(id: string): Promise<Dispute | null> {
    const res = await this.pool.query("SELECT * FROM disputes WHERE id = $1", [id]);
    return res.rows[0] ? mapDispute(res.rows[0]) : null;
  }

  async createDispute(dispute: Dispute): Promise<Dispute> {
    const res = await this.pool.query(
      `INSERT INTO disputes (id, tenant_id, wallet_id, reference_id, amount, currency, reason, description, status, resolution_note, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        dispute.id,
        this.defaultTenantId,
        dispute.walletId,
        dispute.referenceId,
        centsToDecimal(dispute.amountCents),
        dispute.currency,
        dispute.reason,
        dispute.description,
        dispute.status,
        dispute.resolutionNote ?? null,
        dispute.createdAt,
        dispute.updatedAt,
      ]
    );
    return mapDispute(res.rows[0]);
  }

  async updateDispute(id: string, patch: Partial<Dispute>): Promise<Dispute | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      params.push(patch.status);
      sets.push(`status = $${params.length}`);
    }
    if (patch.resolutionNote !== undefined) {
      params.push(patch.resolutionNote);
      sets.push(`resolution_note = $${params.length}`);
    }
    if (patch.updatedAt !== undefined) {
      params.push(patch.updatedAt);
      sets.push(`updated_at = $${params.length}`);
    }
    if (sets.length === 0) return this.getDisputeById(id);
    params.push(id);
    const res = await this.pool.query(
      `UPDATE disputes SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    return res.rows[0] ? mapDispute(res.rows[0]) : null;
  }

  // ── Statements ──────────────────────────────────────────────────────────────
  async listStatements(filter?: {
    walletId?: string;
    period?: string;
  }): Promise<Statement[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.walletId) {
      params.push(filter.walletId);
      conds.push(`wallet_id = $${params.length}`);
    }
    if (filter?.period) {
      params.push(filter.period);
      conds.push(`period = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM statements ${where} ORDER BY period DESC, generated_at DESC`,
      params
    );
    return res.rows.map(mapStatement);
  }

  async getStatementById(id: string): Promise<Statement | null> {
    const res = await this.pool.query("SELECT * FROM statements WHERE id = $1", [id]);
    return res.rows[0] ? mapStatement(res.rows[0]) : null;
  }

  async createStatement(statement: Statement): Promise<Statement> {
    const res = await this.pool.query(
      `INSERT INTO statements (id, tenant_id, wallet_id, period, currency, opening_balance, total_credits, total_debits, closing_balance, entry_count, generated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        statement.id,
        this.defaultTenantId,
        statement.walletId,
        statement.period,
        statement.currency,
        centsToDecimal(statement.openingBalanceCents),
        centsToDecimal(statement.totalCreditsCents),
        centsToDecimal(statement.totalDebitsCents),
        centsToDecimal(statement.closingBalanceCents),
        statement.entryCount,
        statement.generatedAt,
      ]
    );
    return mapStatement(res.rows[0]);
  }

  // ── AI Runs ─────────────────────────────────────────────────────────────────
  async recordAiRun(run: AiRunMetadata): Promise<AiRunMetadata> {
    const res = await this.pool.query(
      `INSERT INTO ai_runs (id, correlation_id, prompt_id, prompt_version, provider, model, outcome, attempts, latency_ms, prompt_tokens, completion_tokens, total_tokens, used_fallback, error_code, prompt_char_count, actor_role, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING *`,
      [
        run.id,
        run.correlationId,
        run.promptId,
        run.promptVersion,
        run.provider,
        run.model,
        run.outcome,
        run.attempts,
        run.latencyMs,
        run.tokenUsage.promptTokens,
        run.tokenUsage.completionTokens,
        run.tokenUsage.totalTokens,
        run.usedFallback,
        run.errorCode ?? null,
        run.promptCharCount,
        run.role,
        run.createdAt,
      ]
    );
    return mapAiRun(res.rows[0]);
  }

  async listAiRuns(filter?: {
    correlationId?: string;
    outcome?: AiRunMetadata["outcome"];
  }): Promise<AiRunMetadata[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (filter?.correlationId) {
      params.push(filter.correlationId);
      conds.push(`correlation_id = $${params.length}`);
    }
    if (filter?.outcome) {
      params.push(filter.outcome);
      conds.push(`outcome = $${params.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const res = await this.pool.query(
      `SELECT * FROM ai_runs ${where} ORDER BY created_at DESC`,
      params
    );
    return res.rows.map(mapAiRun);
  }
}
