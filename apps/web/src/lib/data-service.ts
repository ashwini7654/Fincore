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
  ReconciliationItem,
  RiskAlert,
  StatementSummary,
  Transaction,
  Wallet,
} from "./types";

/**
 * Simulated data-access boundary for Assessment 01.
 * Will be replaced by typed REST calls to `apps/api` in Assessment 02.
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

export async function fetchInitialDashboardData(options?: {
  simulateError?: boolean;
  delayMs?: number;
}): Promise<DashboardBundle> {
  const delayMs = options?.delayMs ?? 120;
  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (options?.simulateError) {
    throw new AppError(
      "SIMULATED_FETCH_FAILURE",
      "Unable to load synthetic FinCore records right now. Please retry."
    );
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

