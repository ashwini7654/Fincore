export type UserRole =
  | "customer"
  | "support_agent"
  | "ops_analyst"
  | "finance_admin"
  | "platform_admin";

export type CurrencyCode = "USD" | "EUR" | "GBP";

export type TransactionStatus = "pending" | "completed" | "failed" | "reversed";

export type TransactionDirection = "debit" | "credit";

export type DisputeStatus = "open" | "under_review" | "resolved" | "rejected";

export type RiskSeverity = "low" | "medium" | "high" | "critical";

export type RiskAlertStatus = "open" | "investigating" | "dismissed" | "escalated";

export type ReconciliationStatus = "matched" | "discrepancy" | "pending_provider";

export interface Wallet {
  id: string;
  name: string;
  currency: CurrencyCode;
  accountMask: string;
  balanceCents: number;
  availableCents: number;
  heldCents: number;
  status: "active" | "frozen";
  isSimulated: true;
  updatedAt: string;
}

export interface Beneficiary {
  id: string;
  name: string;
  institution: string;
  accountMask: string;
  currency: CurrencyCode;
  verified: boolean;
  addedAt: string;
}

export interface Transaction {
  id: string;
  reference: string;
  walletId: string;
  counterpartyName: string;
  beneficiaryId?: string;
  direction: TransactionDirection;
  amountCents: number;
  currency: CurrencyCode;
  status: TransactionStatus;
  category: string;
  description: string;
  createdAt: string;
  failureReason?: string;
  isSimulated: true;
}

export interface Dispute {
  id: string;
  transactionId: string;
  transactionRef: string;
  customerName: string;
  amountCents: number;
  currency: CurrencyCode;
  reason: string;
  description: string;
  status: DisputeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RiskAlert {
  id: string;
  transactionId: string;
  accountMask: string;
  ruleName: string;
  score: number;
  severity: RiskSeverity;
  status: RiskAlertStatus;
  summary: string;
  detectedAt: string;
}

export interface ReconciliationItem {
  id: string;
  providerName: string;
  settlementDate: string;
  ledgerCount: number;
  providerCount: number;
  ledgerTotalCents: number;
  providerTotalCents: number;
  differenceCents: number;
  currency: CurrencyCode;
  status: ReconciliationStatus;
  notes: string;
}

export interface StatementSummary {
  id: string;
  periodLabel: string;
  yearMonth: string;
  currency: CurrencyCode;
  openingBalanceCents: number;
  totalCreditsCents: number;
  totalDebitsCents: number;
  closingBalanceCents: number;
  transactionCount: number;
}

export interface SourceReference {
  id: string;
  type: "wallet" | "transaction" | "dispute" | "risk_alert" | "reconciliation";
  label: string;
  detail: string;
  href: string;
}

export interface AssistantFeedback {
  rating: "helpful" | "needs_correction";
  correctionNote?: string;
  submittedAt: string;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  status: "streaming" | "complete" | "cancelled" | "error";
  sources?: SourceReference[];
  dataExplanation?: string;
  providerName?: string;
  errorMessage?: string;
  feedback?: AssistantFeedback;
}

export interface FinCoreSnapshot {
  wallets: Wallet[];
  beneficiaries: Beneficiary[];
  transactions: Transaction[];
  disputes: Dispute[];
  riskAlerts: RiskAlert[];
  reconciliations: ReconciliationItem[];
  statements: StatementSummary[];
  role: UserRole;
}

