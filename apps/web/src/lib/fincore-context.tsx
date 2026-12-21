"use client";

import { useQuery } from "@tanstack/react-query";
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { isAiFeatureEnabledByEnv } from "./ai-provider";
import { fetchInitialDashboardData } from "./data-service";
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
  AssistantFeedback,
  AssistantMessage,
  Beneficiary,
  Dispute,
  DisputeStatus,
  FinCoreSnapshot,
  ReconciliationItem,
  RiskAlert,
  RiskAlertStatus,
  StatementSummary,
  Transaction,
  UserRole,
  Wallet,
} from "./types";
import type {
  BeneficiaryInput,
  DisputeInput,
  TransferValidated,
} from "./schemas";

interface FinCoreContextValue {
  role: UserRole;
  setRole: (role: UserRole) => void;
  wallets: Wallet[];
  beneficiaries: Beneficiary[];
  transactions: Transaction[];
  disputes: Dispute[];
  riskAlerts: RiskAlert[];
  reconciliations: ReconciliationItem[];
  statements: StatementSummary[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  retryLoad: () => void;
  simulateLoadFailure: boolean;
  setSimulateLoadFailure: (val: boolean) => void;

  // Actions (client-side simulation only)
  submitTransfer: (input: TransferValidated) => Promise<Transaction>;
  addBeneficiary: (input: BeneficiaryInput) => Beneficiary;
  removeBeneficiary: (id: string) => void;
  createDispute: (input: DisputeInput) => Dispute;
  updateDisputeStatus: (id: string, status: DisputeStatus) => void;
  updateRiskAlertStatus: (id: string, status: RiskAlertStatus) => void;

  // AI Assistant state
  aiEnabled: boolean;
  setAiEnabled: (enabled: boolean) => void;
  aiUnavailableSimulated: boolean;
  setAiUnavailableSimulated: (val: boolean) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  assistantMessages: AssistantMessage[];
  setAssistantMessages: React.Dispatch<React.SetStateAction<AssistantMessage[]>>;
  recordAssistantFeedback: (messageId: string, feedback: AssistantFeedback) => void;
  clearAssistantHistory: () => void;
  snapshot: FinCoreSnapshot;
}

const FinCoreContext = createContext<FinCoreContextValue | null>(null);

export interface FinCoreProviderProps {
  children: React.ReactNode;
  initialRole?: UserRole;
  initialAiEnabled?: boolean;
  skipInitialDelay?: boolean;
}

let idCounter = 5000;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

export function FinCoreProvider({
  children,
  initialRole = "customer",
  initialAiEnabled,
  skipInitialDelay = false,
}: FinCoreProviderProps) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [simulateLoadFailure, setSimulateLoadFailure] = useState(false);

  const [wallets, setWallets] = useState<Wallet[]>(INITIAL_WALLETS);
  const [beneficiaries, setBeneficiaries] =
    useState<Beneficiary[]>(INITIAL_BENEFICIARIES);
  const [transactions, setTransactions] =
    useState<Transaction[]>(INITIAL_TRANSACTIONS);
  const [disputes, setDisputes] = useState<Dispute[]>(INITIAL_DISPUTES);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlert[]>(INITIAL_RISK_ALERTS);
  const [reconciliations] =
    useState<ReconciliationItem[]>(INITIAL_RECONCILIATIONS);
  const [statements] = useState<StatementSummary[]>(INITIAL_STATEMENTS);

  const [aiEnabled, setAiEnabled] = useState<boolean>(
    initialAiEnabled ?? isAiFeatureEnabledByEnv()
  );
  const [aiUnavailableSimulated, setAiUnavailableSimulated] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);

  const dashboardQuery = useQuery({
    queryKey: ["fincore-dashboard", simulateLoadFailure],
    queryFn: () =>
      fetchInitialDashboardData({
        simulateError: simulateLoadFailure,
        delayMs: skipInitialDelay ? 0 : 120,
      }),
    retry: false,
  });

  const submitTransfer = useCallback(
    async (input: TransferValidated): Promise<Transaction> => {
      const source = wallets.find((w) => w.id === input.sourceWalletId);
      if (!source) {
        throw new AppError("WALLET_NOT_FOUND", "Selected source wallet was not found.");
      }
      const beneficiary = beneficiaries.find((b) => b.id === input.beneficiaryId);
      if (!beneficiary) {
        throw new AppError(
          "BENEFICIARY_NOT_FOUND",
          "Selected beneficiary was not found."
        );
      }

      const amountCents = Math.round(input.amount * 100);
      if (amountCents > source.availableCents) {
        throw new AppError(
          "INSUFFICIENT_FUNDS",
          `Insufficient available simulated balance in ${source.name}.`
        );
      }

      const now = new Date().toISOString();
      const txId = nextId("tx");
      const reference = `FC-2026-${idCounter}`;

      if (input.simulateFailure) {
        const failedTx: Transaction = {
          id: txId,
          reference,
          walletId: source.id,
          counterpartyName: beneficiary.name,
          beneficiaryId: beneficiary.id,
          direction: "debit",
          amountCents,
          currency: source.currency,
          status: "failed",
          category: "Transfer",
          description: input.description,
          createdAt: now,
          failureReason:
            "Simulated clearing failure — no funds were debited from your simulated wallet.",
          isSimulated: true,
        };
        setTransactions((prev) => [failedTx, ...prev]);
        throw new AppError(
          "TRANSFER_PROVIDER_FAILED",
          "Simulated transfer failed due to a mock provider error. No balance was debited."
        );
      }

      const createdTx: Transaction = {
        id: txId,
        reference,
        walletId: source.id,
        counterpartyName: beneficiary.name,
        beneficiaryId: beneficiary.id,
        direction: "debit",
        amountCents,
        currency: source.currency,
        status: "pending",
        category: "Transfer",
        description: input.description,
        createdAt: now,
        isSimulated: true,
      };

      setWallets((prev) =>
        prev.map((w) =>
          w.id === source.id
            ? {
                ...w,
                availableCents: w.availableCents - amountCents,
                heldCents: w.heldCents + amountCents,
                updatedAt: now,
              }
            : w
        )
      );
      setTransactions((prev) => [createdTx, ...prev]);
      return createdTx;
    },
    [wallets, beneficiaries]
  );

  const addBeneficiary = useCallback((input: BeneficiaryInput): Beneficiary => {
    const newBen: Beneficiary = {
      id: nextId("ben"),
      name: input.name,
      institution: input.institution,
      accountMask: `•••• ${input.accountMask}`,
      currency: input.currency,
      verified: false,
      addedAt: new Date().toISOString(),
    };
    setBeneficiaries((prev) => [newBen, ...prev]);
    return newBen;
  }, []);

  const removeBeneficiary = useCallback((id: string) => {
    setBeneficiaries((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const createDispute = useCallback(
    (input: DisputeInput): Dispute => {
      const tx = transactions.find((t) => t.id === input.transactionId);
      const now = new Date().toISOString();
      const newDispute: Dispute = {
        id: nextId("dsp"),
        transactionId: input.transactionId,
        transactionRef: tx?.reference ?? input.transactionId,
        customerName: "Aarav Mehta (Synthetic)",
        amountCents: tx?.amountCents ?? 0,
        currency: tx?.currency ?? "USD",
        reason: input.reason,
        description: input.description,
        status: "open",
        createdAt: now,
        updatedAt: now,
      };
      setDisputes((prev) => [newDispute, ...prev]);
      return newDispute;
    },
    [transactions]
  );

  const updateDisputeStatus = useCallback((id: string, status: DisputeStatus) => {
    const now = new Date().toISOString();
    setDisputes((prev) =>
      prev.map((d) => (d.id === id ? { ...d, status, updatedAt: now } : d))
    );
  }, []);

  const updateRiskAlertStatus = useCallback(
    (id: string, status: RiskAlertStatus) => {
      setRiskAlerts((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status } : a))
      );
    },
    []
  );

  const recordAssistantFeedback = useCallback(
    (messageId: string, feedback: AssistantFeedback) => {
      setAssistantMessages((prev) =>
        prev.map((msg) => (msg.id === messageId ? { ...msg, feedback } : msg))
      );
    },
    []
  );

  const clearAssistantHistory = useCallback(() => {
    setAssistantMessages([]);
  }, []);

  const snapshot = useMemo<FinCoreSnapshot>(
    () => ({
      wallets,
      beneficiaries,
      transactions,
      disputes,
      riskAlerts,
      reconciliations,
      statements,
      role,
    }),
    [
      wallets,
      beneficiaries,
      transactions,
      disputes,
      riskAlerts,
      reconciliations,
      statements,
      role,
    ]
  );

  const value = useMemo<FinCoreContextValue>(
    () => ({
      role,
      setRole,
      wallets,
      beneficiaries,
      transactions,
      disputes,
      riskAlerts,
      reconciliations,
      statements,
      isLoading: dashboardQuery.isLoading,
      isError: dashboardQuery.isError,
      error: dashboardQuery.error,
      retryLoad: () => {
        setSimulateLoadFailure(false);
        void dashboardQuery.refetch();
      },
      simulateLoadFailure,
      setSimulateLoadFailure,
      submitTransfer,
      addBeneficiary,
      removeBeneficiary,
      createDispute,
      updateDisputeStatus,
      updateRiskAlertStatus,
      aiEnabled,
      setAiEnabled,
      aiUnavailableSimulated,
      setAiUnavailableSimulated,
      assistantOpen,
      setAssistantOpen,
      assistantMessages,
      setAssistantMessages,
      recordAssistantFeedback,
      clearAssistantHistory,
      snapshot,
    }),
    [
      role,
      wallets,
      beneficiaries,
      transactions,
      disputes,
      riskAlerts,
      reconciliations,
      statements,
      dashboardQuery,
      simulateLoadFailure,
      submitTransfer,
      addBeneficiary,
      removeBeneficiary,
      createDispute,
      updateDisputeStatus,
      updateRiskAlertStatus,
      aiEnabled,
      aiUnavailableSimulated,
      assistantOpen,
      assistantMessages,
      recordAssistantFeedback,
      clearAssistantHistory,
      snapshot,
    ]
  );

  return (
    <FinCoreContext.Provider value={value}>{children}</FinCoreContext.Provider>
  );
}

export function useFinCore() {
  const ctx = useContext(FinCoreContext);
  if (!ctx) {
    throw new Error("useFinCore must be used inside FinCoreProvider");
  }
  return ctx;
}

