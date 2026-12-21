export type UserRole =
  | "customer"
  | "support_agent"
  | "ops_analyst"
  | "finance_admin"
  | "platform_admin";

export type CurrencyCode = "USD" | "EUR" | "GBP";

export interface Account {
  id: string;
  ownerId: string;
  holderName: string;
  email: string;
  type: "personal" | "business";
  status: "active" | "restricted" | "closed";
  createdAt: string;
  updatedAt: string;
}

export interface Wallet {
  id: string;
  accountId: string;
  name: string;
  currency: CurrencyCode;
  accountMask: string;
  balanceCents: number;
  availableCents: number;
  heldCents: number;
  status: "active" | "frozen";
  isSimulated: true;
  createdAt: string;
  updatedAt: string;
}

export interface Beneficiary {
  id: string;
  accountId: string;
  name: string;
  institution: string;
  accountMask: string;
  currency: CurrencyCode;
  verified: boolean;
  createdAt: string;
}

export type TransferStatus = "pending" | "completed" | "failed" | "reversed";

export interface Transfer {
  id: string;
  reference: string;
  sourceWalletId: string;
  beneficiaryId: string;
  amountCents: number;
  currency: CurrencyCode;
  description: string;
  status: TransferStatus;
  idempotencyKey?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentIntentStatus =
  | "requires_confirmation"
  | "succeeded"
  | "cancelled"
  | "failed";

export interface PaymentIntent {
  id: string;
  walletId: string;
  amountCents: number;
  currency: CurrencyCode;
  merchantName: string;
  description: string;
  status: PaymentIntentStatus;
  refundedCents: number;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Refund {
  id: string;
  paymentIntentId: string;
  walletId: string;
  amountCents: number;
  currency: CurrencyCode;
  reason: string;
  status: "succeeded" | "failed";
  createdAt: string;
}

export interface Reversal {
  id: string;
  transferId: string;
  walletId: string;
  amountCents: number;
  currency: CurrencyCode;
  reason: string;
  status: "completed";
  createdAt: string;
}

export type DisputeStatus = "open" | "under_review" | "resolved" | "rejected";

export interface Dispute {
  id: string;
  referenceId: string;
  walletId: string;
  amountCents: number;
  currency: CurrencyCode;
  reason: string;
  description: string;
  status: DisputeStatus;
  resolutionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Statement {
  id: string;
  walletId: string;
  period: string;
  currency: CurrencyCode;
  openingBalanceCents: number;
  totalCreditsCents: number;
  totalDebitsCents: number;
  closingBalanceCents: number;
  entryCount: number;
  generatedAt: string;
}

export interface AiRunMetadata {
  id: string;
  correlationId: string;
  promptId: string;
  promptVersion: string;
  provider: string;
  model: string;
  outcome: "success" | "fallback_success" | "error" | "disabled";
  attempts: number;
  latencyMs: number;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  usedFallback: boolean;
  errorCode?: string;
  promptCharCount: number;
  role: UserRole;
  createdAt: string;
}

