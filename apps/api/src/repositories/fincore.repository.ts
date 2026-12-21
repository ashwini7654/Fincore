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

/**
 * Clean async repository contract for FinCore API services.
 * Assessment 03 plugs in a PostgreSQL double-entry ledger implementation
 * behind this boundary without changing Express routes or orchestration logic.
 */

export interface FinCoreRepository {
  // Accounts
  listAccounts(filter?: { status?: Account["status"]; type?: Account["type"] }): Promise<Account[]>;
  getAccountById(id: string): Promise<Account | null>;
  createAccount(account: Account): Promise<Account>;
  updateAccount(id: string, patch: Partial<Pick<Account, "status" | "holderName" | "updatedAt">>): Promise<Account | null>;

  // Wallets
  listWallets(filter?: { accountId?: string; currency?: Wallet["currency"]; status?: Wallet["status"] }): Promise<Wallet[]>;
  getWalletById(id: string): Promise<Wallet | null>;
  createWallet(wallet: Wallet): Promise<Wallet>;
  updateWallet(id: string, patch: Partial<Wallet>): Promise<Wallet | null>;

  // Beneficiaries
  listBeneficiaries(filter?: { accountId?: string; currency?: Beneficiary["currency"] }): Promise<Beneficiary[]>;
  getBeneficiaryById(id: string): Promise<Beneficiary | null>;
  createBeneficiary(beneficiary: Beneficiary): Promise<Beneficiary>;
  deleteBeneficiary(id: string): Promise<boolean>;

  // Transfers
  listTransfers(filter?: { sourceWalletId?: string; status?: Transfer["status"] }): Promise<Transfer[]>;
  getTransferById(id: string): Promise<Transfer | null>;
  getTransferByIdempotencyKey(key: string): Promise<Transfer | null>;
  createTransfer(transfer: Transfer): Promise<Transfer>;
  updateTransfer(id: string, patch: Partial<Transfer>): Promise<Transfer | null>;

  // Payment Intents
  listPaymentIntents(filter?: { walletId?: string; status?: PaymentIntent["status"] }): Promise<PaymentIntent[]>;
  getPaymentIntentById(id: string): Promise<PaymentIntent | null>;
  getPaymentIntentByIdempotencyKey(key: string): Promise<PaymentIntent | null>;
  createPaymentIntent(intent: PaymentIntent): Promise<PaymentIntent>;
  updatePaymentIntent(id: string, patch: Partial<PaymentIntent>): Promise<PaymentIntent | null>;

  // Refunds
  listRefunds(filter?: { paymentIntentId?: string; walletId?: string }): Promise<Refund[]>;
  getRefundById(id: string): Promise<Refund | null>;
  createRefund(refund: Refund): Promise<Refund>;

  // Reversals
  listReversals(filter?: { transferId?: string; walletId?: string }): Promise<Reversal[]>;
  getReversalById(id: string): Promise<Reversal | null>;
  getReversalByTransferId(transferId: string): Promise<Reversal | null>;
  createReversal(reversal: Reversal): Promise<Reversal>;

  // Disputes
  listDisputes(filter?: { walletId?: string; status?: Dispute["status"] }): Promise<Dispute[]>;
  getDisputeById(id: string): Promise<Dispute | null>;
  createDispute(dispute: Dispute): Promise<Dispute>;
  updateDispute(id: string, patch: Partial<Dispute>): Promise<Dispute | null>;

  // Statements
  listStatements(filter?: { walletId?: string; period?: string }): Promise<Statement[]>;
  getStatementById(id: string): Promise<Statement | null>;
  createStatement(statement: Statement): Promise<Statement>;

  // AI Request Metadata (NO secrets or raw sensitive prompt content)
  recordAiRun(run: AiRunMetadata): Promise<AiRunMetadata>;
  listAiRuns(filter?: { correlationId?: string; outcome?: AiRunMetadata["outcome"] }): Promise<AiRunMetadata[]>;
}

