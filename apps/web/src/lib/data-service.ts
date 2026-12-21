import { apiRequest, isMockDataMode } from "./api-client";
import { AppError } from "./errors";
import {
  INITIAL_BENEFICIARIES,
  INITIAL_DISPUTES,
  INITIAL_RECONCILIATIONS,
  INITIAL_RISK_ALERTS,
  INITIAL_STATEMENTS,
  INITIAL_TRANSACTIONS,
  INITIAL_WALLETS,
} from "./fixtures";
import type {
  Beneficiary,
  Dispute,
  DisputeStatus,
  ReconciliationItem,
  RiskAlert,
  StatementSummary,
  Transaction,
  Wallet,
} from "./types";

/**
 * Data-access boundary for FinCore web.
 * Calls live `apps/api` REST endpoints by default; falls back to deterministic
 * fixtures only when `NEXT_PUBLIC_USE_MOCK_DATA=true` or in unit tests.
 */

export interface DashboardBundle {
  wallets: Wallet[];
  beneficiaries: Beneficiary[];
  transactions: Transaction[];
  disputes: Dispute[];
  riskAlerts: RiskAlert[];
  reconciliations: ReconciliationItem[];
  statements: StatementSummary[];
}

interface ApiBeneficiary {
  id: string;
  name: string;
  institution: string;
  accountMask: string;
  currency: Beneficiary["currency"];
  verified: boolean;
  createdAt: string;
}

interface ApiTransfer {
  id: string;
  reference: string;
  sourceWalletId: string;
  beneficiaryId: string;
  amountCents: number;
  currency: Transaction["currency"];
  description: string;
  status: Transaction["status"];
  failureReason?: string;
  createdAt: string;
}

interface ApiDispute {
  id: string;
  referenceId: string;
  walletId: string;
  amountCents: number;
  currency: Dispute["currency"];
  reason: string;
  description: string;
  status: DisputeStatus;
  createdAt: string;
  updatedAt: string;
}

interface ApiStatement {
  id: string;
  period: string;
  currency: StatementSummary["currency"];
  openingBalanceCents: number;
  totalCreditsCents: number;
  totalDebitsCents: number;
  closingBalanceCents: number;
  entryCount: number;
}

export async function fetchInitialDashboardData(options?: {
  simulateError?: boolean;
  delayMs?: number;
  forceLiveApi?: boolean;
}): Promise<DashboardBundle> {
  if (options?.simulateError) {
    throw new AppError(
      "SIMULATED_FETCH_FAILURE",
      "Unable to load synthetic FinCore records right now. Please retry."
    );
  }

  if (!options?.forceLiveApi && isMockDataMode()) {
    const delayMs = options?.delayMs ?? 120;
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return {
      wallets: INITIAL_WALLETS,
      beneficiaries: INITIAL_BENEFICIARIES,
      transactions: INITIAL_TRANSACTIONS,
      disputes: INITIAL_DISPUTES,
      riskAlerts: INITIAL_RISK_ALERTS,
      reconciliations: INITIAL_RECONCILIATIONS,
      statements: INITIAL_STATEMENTS,
    };
  }

  const [wallets, rawBeneficiaries, rawTransfers, rawDisputes, rawStatements] =
    await Promise.all([
      apiRequest<Wallet[]>("/api/v1/wallets"),
      apiRequest<ApiBeneficiary[]>("/api/v1/beneficiaries"),
      apiRequest<ApiTransfer[]>("/api/v1/transfers"),
      apiRequest<ApiDispute[]>("/api/v1/disputes"),
      apiRequest<ApiStatement[]>("/api/v1/statements"),
    ]);

  const beneficiaryMap = new Map(rawBeneficiaries.map((b) => [b.id, b.name]));

  const beneficiaries: Beneficiary[] = rawBeneficiaries.map((b) => ({
    id: b.id,
    name: b.name,
    institution: b.institution,
    accountMask: b.accountMask,
    currency: b.currency,
    verified: b.verified,
    addedAt: b.createdAt,
  }));

  const transactions: Transaction[] = rawTransfers.map((t) => ({
    id: t.id,
    reference: t.reference,
    walletId: t.sourceWalletId,
    counterpartyName: beneficiaryMap.get(t.beneficiaryId) ?? "Beneficiary",
    beneficiaryId: t.beneficiaryId,
    direction: "debit",
    amountCents: t.amountCents,
    currency: t.currency,
    status: t.status,
    category: "Transfer",
    description: t.description,
    createdAt: t.createdAt,
    failureReason: t.failureReason,
    isSimulated: true,
  }));

  const disputes: Dispute[] = rawDisputes.map((d) => ({
    id: d.id,
    transactionId: d.referenceId,
    transactionRef: d.referenceId,
    customerName: "Account Holder",
    amountCents: d.amountCents,
    currency: d.currency,
    reason: d.reason,
    description: d.description,
    status: d.status,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  }));

  const statements: StatementSummary[] = rawStatements.map((s) => ({
    id: s.id,
    periodLabel: s.period,
    yearMonth: s.period,
    currency: s.currency,
    openingBalanceCents: s.openingBalanceCents,
    totalCreditsCents: s.totalCreditsCents,
    totalDebitsCents: s.totalDebitsCents,
    closingBalanceCents: s.closingBalanceCents,
    transactionCount: s.entryCount,
  }));

  return {
    wallets,
    beneficiaries,
    transactions,
    disputes,
    riskAlerts: INITIAL_RISK_ALERTS,
    reconciliations: INITIAL_RECONCILIATIONS,
    statements,
  };
}

export async function createTransferApi(input: {
  sourceWalletId: string;
  beneficiaryId: string;
  amountCents: number;
  currency: Transaction["currency"];
  description: string;
  idempotencyKey?: string;
}): Promise<ApiTransfer> {
  return apiRequest<ApiTransfer>("/api/v1/transfers", {
    method: "POST",
    body: input,
    headers: input.idempotencyKey
      ? { "Idempotency-Key": input.idempotencyKey }
      : undefined,
  });
}

export async function createBeneficiaryApi(input: {
  accountId: string;
  name: string;
  institution: string;
  accountMask: string;
  currency: Beneficiary["currency"];
}): Promise<ApiBeneficiary> {
  return apiRequest<ApiBeneficiary>("/api/v1/beneficiaries", {
    method: "POST",
    body: input,
  });
}

export async function deleteBeneficiaryApi(id: string): Promise<void> {
  await apiRequest<unknown>(`/api/v1/beneficiaries/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function createDisputeApi(input: {
  referenceId: string;
  walletId: string;
  amountCents: number;
  currency: Dispute["currency"];
  reason: string;
  description: string;
}): Promise<ApiDispute> {
  return apiRequest<ApiDispute>("/api/v1/disputes", {
    method: "POST",
    body: input,
  });
}

export async function updateDisputeStatusApi(
  id: string,
  status: DisputeStatus,
  resolutionNote?: string
): Promise<ApiDispute> {
  return apiRequest<ApiDispute>(
    `/api/v1/disputes/${encodeURIComponent(id)}/status`,
    {
      method: "PATCH",
      body: { status, resolutionNote },
    }
  );
}

