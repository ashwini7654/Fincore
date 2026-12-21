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
 * Deterministic in-memory repository seeded with synthetic fixtures.
 * Used for Assessment 02 local runs and automated tests until PostgreSQL
 * persistence replaces it in Assessment 03.
 */

export class InMemoryFinCoreRepository implements FinCoreRepository {
  private accounts: Account[] = [
    {
      id: "acc_1001",
      ownerId: "usr_demo_01",
      holderName: "Aarav Mehta (Synthetic)",
      email: "aarav.synthetic@fincore.example",
      type: "personal",
      status: "active",
      createdAt: "2026-10-01T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
    },
  ];

  private wallets: Wallet[] = [
    {
      id: "wal_usd_01",
      accountId: "acc_1001",
      name: "Primary Operating Wallet",
      currency: "USD",
      accountMask: "•••• 4821",
      balanceCents: 1_245_075,
      availableCents: 1_213_075,
      heldCents: 32_000,
      status: "active",
      isSimulated: true,
      createdAt: "2026-10-01T09:05:00.000Z",
      updatedAt: "2026-12-21T09:15:00.000Z",
    },
    {
      id: "wal_eur_01",
      accountId: "acc_1001",
      name: "European Travel Wallet",
      currency: "EUR",
      accountMask: "•••• 7734",
      balanceCents: 482_550,
      availableCents: 482_550,
      heldCents: 0,
      status: "active",
      isSimulated: true,
      createdAt: "2026-10-10T12:00:00.000Z",
      updatedAt: "2026-12-20T18:40:00.000Z",
    },
  ];

  private beneficiaries: Beneficiary[] = [
    {
      id: "ben_01",
      accountId: "acc_1001",
      name: "Maya Patel (Synthetic)",
      institution: "Horizon Mock Bank",
      accountMask: "•••• 9012",
      currency: "USD",
      verified: true,
      createdAt: "2026-10-14T10:00:00.000Z",
    },
    {
      id: "ben_02",
      accountId: "acc_1001",
      name: "Lukas Weber (Synthetic)",
      institution: "EuroTest Clearing",
      accountMask: "•••• 5561",
      currency: "EUR",
      verified: true,
      createdAt: "2026-11-19T08:15:00.000Z",
    },
  ];

  private transfers: Transfer[] = [
    {
      id: "trf_1001",
      reference: "FC-2026-1001",
      sourceWalletId: "wal_usd_01",
      beneficiaryId: "ben_01",
      amountCents: 75_000,
      currency: "USD",
      description: "Shared apartment rent split",
      status: "completed",
      createdAt: "2026-12-17T13:05:00.000Z",
      updatedAt: "2026-12-17T13:06:00.000Z",
    },
    {
      id: "trf_1002",
      reference: "FC-2026-1002",
      sourceWalletId: "wal_usd_01",
      beneficiaryId: "ben_01",
      amountCents: 32_000,
      currency: "USD",
      description: "Scheduled utility settlement hold",
      status: "pending",
      createdAt: "2026-12-21T08:30:00.000Z",
      updatedAt: "2026-12-21T08:30:00.000Z",
    },
  ];

  private paymentIntents: PaymentIntent[] = [
    {
      id: "pi_2001",
      walletId: "wal_usd_01",
      amountCents: 18_999,
      currency: "USD",
      merchantName: "CloudStore Demo Merchant",
      description: "Annual cloud storage renewal",
      status: "succeeded",
      refundedCents: 0,
      createdAt: "2026-12-19T22:00:00.000Z",
      updatedAt: "2026-12-19T22:01:00.000Z",
    },
  ];

  private refunds: Refund[] = [];
  private reversals: Reversal[] = [];

  private disputes: Dispute[] = [
    {
      id: "dsp_201",
      referenceId: "pi_2001",
      walletId: "wal_usd_01",
      amountCents: 18_999,
      currency: "USD",
      reason: "Duplicate charge",
      description: "Checkout retried after timeout and showed a temporary debit notification.",
      status: "under_review",
      createdAt: "2026-12-20T10:15:00.000Z",
      updatedAt: "2026-12-20T14:20:00.000Z",
    },
  ];

  private statements: Statement[] = [
    {
      id: "stmt_2026_12",
      walletId: "wal_usd_01",
      period: "2026-12",
      currency: "USD",
      openingBalanceCents: 929_804,
      totalCreditsCents: 456_500,
      totalDebitsCents: 141_229,
      closingBalanceCents: 1_245_075,
      entryCount: 6,
      generatedAt: "2026-12-21T06:00:00.000Z",
    },
  ];

  private aiRuns: AiRunMetadata[] = [];

  async listAccounts(filter?: { status?: Account["status"]; type?: Account["type"] }): Promise<Account[]> {
    return this.accounts.filter((a) => {
      if (filter?.status && a.status !== filter.status) return false;
      if (filter?.type && a.type !== filter.type) return false;
      return true;
    });
  }
  async getAccountById(id: string): Promise<Account | null> {
    return this.accounts.find((a) => a.id === id) ?? null;
  }
  async createAccount(account: Account): Promise<Account> {
    this.accounts.unshift(account);
    return account;
  }
  async updateAccount(id: string, patch: Partial<Pick<Account, "status" | "holderName" | "updatedAt">>): Promise<Account | null> {
    const idx = this.accounts.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    this.accounts[idx] = { ...this.accounts[idx], ...patch };
    return this.accounts[idx];
  }

  async listWallets(filter?: { accountId?: string; currency?: Wallet["currency"]; status?: Wallet["status"] }): Promise<Wallet[]> {
    return this.wallets.filter((w) => {
      if (filter?.accountId && w.accountId !== filter.accountId) return false;
      if (filter?.currency && w.currency !== filter.currency) return false;
      if (filter?.status && w.status !== filter.status) return false;
      return true;
    });
  }
  async getWalletById(id: string): Promise<Wallet | null> {
    return this.wallets.find((w) => w.id === id) ?? null;
  }
  async createWallet(wallet: Wallet): Promise<Wallet> {
    this.wallets.unshift(wallet);
    return wallet;
  }
  async updateWallet(id: string, patch: Partial<Wallet>): Promise<Wallet | null> {
    const idx = this.wallets.findIndex((w) => w.id === id);
    if (idx === -1) return null;
    this.wallets[idx] = { ...this.wallets[idx], ...patch };
    return this.wallets[idx];
  }

  async listBeneficiaries(filter?: { accountId?: string; currency?: Beneficiary["currency"] }): Promise<Beneficiary[]> {
    return this.beneficiaries.filter((b) => {
      if (filter?.accountId && b.accountId !== filter.accountId) return false;
      if (filter?.currency && b.currency !== filter.currency) return false;
      return true;
    });
  }
  async getBeneficiaryById(id: string): Promise<Beneficiary | null> {
    return this.beneficiaries.find((b) => b.id === id) ?? null;
  }
  async createBeneficiary(beneficiary: Beneficiary): Promise<Beneficiary> {
    this.beneficiaries.unshift(beneficiary);
    return beneficiary;
  }
  async deleteBeneficiary(id: string): Promise<boolean> {
    const idx = this.beneficiaries.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    this.beneficiaries.splice(idx, 1);
    return true;
  }

  async listTransfers(filter?: { sourceWalletId?: string; status?: Transfer["status"] }): Promise<Transfer[]> {
    return this.transfers.filter((t) => {
      if (filter?.sourceWalletId && t.sourceWalletId !== filter.sourceWalletId) return false;
      if (filter?.status && t.status !== filter.status) return false;
      return true;
    });
  }
  async getTransferById(id: string): Promise<Transfer | null> {
    return this.transfers.find((t) => t.id === id) ?? null;
  }
  async getTransferByIdempotencyKey(key: string): Promise<Transfer | null> {
    return this.transfers.find((t) => t.idempotencyKey === key) ?? null;
  }
  async createTransfer(transfer: Transfer): Promise<Transfer> {
    this.transfers.unshift(transfer);
    return transfer;
  }
  async updateTransfer(id: string, patch: Partial<Transfer>): Promise<Transfer | null> {
    const idx = this.transfers.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    this.transfers[idx] = { ...this.transfers[idx], ...patch };
    return this.transfers[idx];
  }

  async listPaymentIntents(filter?: { walletId?: string; status?: PaymentIntent["status"] }): Promise<PaymentIntent[]> {
    return this.paymentIntents.filter((p) => {
      if (filter?.walletId && p.walletId !== filter.walletId) return false;
      if (filter?.status && p.status !== filter.status) return false;
      return true;
    });
  }
  async getPaymentIntentById(id: string): Promise<PaymentIntent | null> {
    return this.paymentIntents.find((p) => p.id === id) ?? null;
  }
  async getPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null> {
    return this.paymentIntents.find((p) => p.idempotencyKey === key) ?? null;
  }
  async createPaymentIntent(intent: PaymentIntent): Promise<PaymentIntent> {
    this.paymentIntents.unshift(intent);
    return intent;
  }
  async updatePaymentIntent(id: string, patch: Partial<PaymentIntent>): Promise<PaymentIntent | null> {
    const idx = this.paymentIntents.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    this.paymentIntents[idx] = { ...this.paymentIntents[idx], ...patch };
    return this.paymentIntents[idx];
  }

  async listRefunds(filter?: { paymentIntentId?: string; walletId?: string }): Promise<Refund[]> {
    return this.refunds.filter((r) => {
      if (filter?.paymentIntentId && r.paymentIntentId !== filter.paymentIntentId) return false;
      if (filter?.walletId && r.walletId !== filter.walletId) return false;
      return true;
    });
  }
  async getRefundById(id: string): Promise<Refund | null> {
    return this.refunds.find((r) => r.id === id) ?? null;
  }
  async createRefund(refund: Refund): Promise<Refund> {
    this.refunds.unshift(refund);
    return refund;
  }

  async listReversals(filter?: { transferId?: string; walletId?: string }): Promise<Reversal[]> {
    return this.reversals.filter((r) => {
      if (filter?.transferId && r.transferId !== filter.transferId) return false;
      if (filter?.walletId && r.walletId !== filter.walletId) return false;
      return true;
    });
  }
  async getReversalById(id: string): Promise<Reversal | null> {
    return this.reversals.find((r) => r.id === id) ?? null;
  }
  async getReversalByTransferId(transferId: string): Promise<Reversal | null> {
    return this.reversals.find((r) => r.transferId === transferId) ?? null;
  }
  async createReversal(reversal: Reversal): Promise<Reversal> {
    this.reversals.unshift(reversal);
    return reversal;
  }

  async listDisputes(filter?: { walletId?: string; status?: Dispute["status"] }): Promise<Dispute[]> {
    return this.disputes.filter((d) => {
      if (filter?.walletId && d.walletId !== filter.walletId) return false;
      if (filter?.status && d.status !== filter.status) return false;
      return true;
    });
  }
  async getDisputeById(id: string): Promise<Dispute | null> {
    return this.disputes.find((d) => d.id === id) ?? null;
  }
  async createDispute(dispute: Dispute): Promise<Dispute> {
    this.disputes.unshift(dispute);
    return dispute;
  }
  async updateDispute(id: string, patch: Partial<Dispute>): Promise<Dispute | null> {
    const idx = this.disputes.findIndex((d) => d.id === id);
    if (idx === -1) return null;
    this.disputes[idx] = { ...this.disputes[idx], ...patch };
    return this.disputes[idx];
  }

  async listStatements(filter?: { walletId?: string; period?: string }): Promise<Statement[]> {
    return this.statements.filter((s) => {
      if (filter?.walletId && s.walletId !== filter.walletId) return false;
      if (filter?.period && s.period !== filter.period) return false;
      return true;
    });
  }
  async getStatementById(id: string): Promise<Statement | null> {
    return this.statements.find((s) => s.id === id) ?? null;
  }
  async createStatement(statement: Statement): Promise<Statement> {
    this.statements.unshift(statement);
    return statement;
  }

  async recordAiRun(run: AiRunMetadata): Promise<AiRunMetadata> {
    this.aiRuns.unshift(run);
    return run;
  }
  async listAiRuns(filter?: { correlationId?: string; outcome?: AiRunMetadata["outcome"] }): Promise<AiRunMetadata[]> {
    return this.aiRuns.filter((r) => {
      if (filter?.correlationId && r.correlationId !== filter.correlationId) return false;
      if (filter?.outcome && r.outcome !== filter.outcome) return false;
      return true;
    });
  }
}

