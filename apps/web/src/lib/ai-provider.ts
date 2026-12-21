import { AppError } from "./errors";
import { formatCurrency } from "./format";
import type { FinCoreSnapshot, SourceReference } from "./types";

/**
 * Provider-agnostic AI assistant contract for Assessment 01.
 * Uses a deterministic mock provider by default so workflows never depend on
 * paid external APIs and remain reproducible in automated tests.
 */

export interface AssistantStreamChunk {
  textDelta: string;
  done?: boolean;
  sources?: SourceReference[];
  dataExplanation?: string;
  providerName?: string;
}

export interface AssistantProviderRequest {
  prompt: string;
  snapshot: FinCoreSnapshot;
  signal: AbortSignal;
  simulateUnavailable?: boolean;
}

export interface AiAssistantProvider {
  name: string;
  streamResponse(
    request: AssistantProviderRequest
  ): AsyncGenerator<AssistantStreamChunk, void, unknown>;
}

const OPERATIONS_ROLES = new Set([
  "ops_analyst",
  "finance_admin",
  "platform_admin",
]);

function canAccessOperationsData(role: FinCoreSnapshot["role"]): boolean {
  return OPERATIONS_ROLES.has(role);
}

function buildGroundedAnswer(
  prompt: string,
  snapshot: FinCoreSnapshot
): {
  fullText: string;
  sources: SourceReference[];
  dataExplanation: string;
} {
  const q = prompt.toLowerCase();

  if (q.includes("risk") || q.includes("alert") || q.includes("reconcil")) {
    if (!canAccessOperationsData(snapshot.role)) {
      return {
        fullText:
          "Risk alerts and reconciliation details are restricted to Operations roles (ops_analyst, finance_admin, or platform_admin). Your current simulated role is Customer, so I cannot reveal internal operations records. You can ask about your simulated wallet balances, transactions, beneficiaries, or disputes instead.",
        sources: [],
        dataExplanation:
          "Enforced role boundary: operations risk and reconciliation fixtures are excluded for the customer role.",
      };
    }

    const openAlerts = snapshot.riskAlerts.filter(
      (a) => a.status === "open" || a.status === "investigating"
    );
    const discrepancies = snapshot.reconciliations.filter(
      (r) => r.status !== "matched"
    );

    const sources: SourceReference[] = [
      ...openAlerts.slice(0, 3).map((a) => ({
        id: a.id,
        type: "risk_alert" as const,
        label: `${a.id} · ${a.ruleName} (score ${a.score})`,
        detail: `${a.severity.toUpperCase()} — ${a.summary}`,
        href: "/operations",
      })),
      ...discrepancies.slice(0, 2).map((r) => ({
        id: r.id,
        type: "reconciliation" as const,
        label: `${r.id} · ${r.providerName}`,
        detail: `Variance ${formatCurrency(r.differenceCents, r.currency)} (${r.status})`,
        href: "/operations",
      })),
    ];

    return {
      fullText: `Based on simulated operations records, there are ${openAlerts.length} active risk alert(s) (note: risk scores are decision support, not proof of fraud) and ${discrepancies.length} non-matched reconciliation batch(es). Highest priority item: ${
        openAlerts[0]
          ? `${openAlerts[0].ruleName} (score ${openAlerts[0].score}, ${openAlerts[0].severity})`
          : "none currently open"
      }. ${
        discrepancies[0]
          ? `Largest reconciliation variance is ${formatCurrency(
              discrepancies[0].differenceCents,
              discrepancies[0].currency
            )} with ${discrepancies[0].providerName}.`
          : "All reconciliation batches are matched."
      }`,
      sources,
      dataExplanation: `Grounded in ${openAlerts.length} active risk alert record(s) and ${discrepancies.length} reconciliation batch(es) visible to role "${snapshot.role}".`,
    };
  }

  if (q.includes("dispute")) {
    const visibleDisputes = snapshot.disputes;
    const activeCount = visibleDisputes.filter(
      (d) => d.status === "open" || d.status === "under_review"
    ).length;
    const sources: SourceReference[] = visibleDisputes.slice(0, 3).map((d) => ({
      id: d.id,
      type: "dispute",
      label: `${d.id} · ${d.transactionRef}`,
      detail: `${d.reason} — ${formatCurrency(d.amountCents, d.currency)} (${d.status})`,
      href: "/disputes",
    }));

    return {
      fullText: `You have ${visibleDisputes.length} simulated dispute record(s), with ${activeCount} currently open or under review. ${
        visibleDisputes[0]
          ? `Latest dispute ${visibleDisputes[0].id} references ${visibleDisputes[0].transactionRef} (${visibleDisputes[0].reason}, status: ${visibleDisputes[0].status}).`
          : "No disputes are on file."
      }`,
      sources,
      dataExplanation: `Computed from ${visibleDisputes.length} synthetic dispute record(s) in your session state.`,
    };
  }

  if (q.includes("pending") || q.includes("failed") || q.includes("revers")) {
    const flagged = snapshot.transactions.filter((t) => t.status !== "completed");
    const sources: SourceReference[] = flagged.slice(0, 4).map((t) => ({
      id: t.id,
      type: "transaction",
      label: `${t.reference} · ${t.counterpartyName}`,
      detail: `${formatCurrency(t.amountCents, t.currency)} — ${t.status}`,
      href: "/transactions",
    }));

    const counts = {
      pending: flagged.filter((t) => t.status === "pending").length,
      failed: flagged.filter((t) => t.status === "failed").length,
      reversed: flagged.filter((t) => t.status === "reversed").length,
    };

    return {
      fullText: `Across your simulated transactions, I found ${counts.pending} pending, ${counts.failed} failed, and ${counts.reversed} reversed item(s). ${
        flagged[0]
          ? `For example, ${flagged[0].reference} (${flagged[0].counterpartyName}) for ${formatCurrency(
              flagged[0].amountCents,
              flagged[0].currency
            )} is currently ${flagged[0].status}.`
          : "All transactions are completed."
      } Remember that final settlement states will be enforced by the backend ledger in later assessments.`,
      sources,
      dataExplanation: `Filtered ${snapshot.transactions.length} synthetic transactions for non-completed statuses (pending, failed, reversed).`,
    };
  }

  // Default: summarize simulated wallet balances + recent activity
  const primaryWallet = snapshot.wallets[0];
  const walletList = snapshot.wallets
    .map(
      (w) =>
        `${w.name}: ${formatCurrency(w.balanceCents, w.currency)} Simulated Balance`
    )
    .join("; ");

  const recentTx = snapshot.transactions[0];
  const sources: SourceReference[] = [
    ...snapshot.wallets.map((w) => ({
      id: w.id,
      type: "wallet" as const,
      label: `${w.name} (${w.accountMask})`,
      detail: `Simulated Balance ${formatCurrency(w.balanceCents, w.currency)} · Available ${formatCurrency(w.availableCents, w.currency)}`,
      href: "/",
    })),
    ...(recentTx
      ? [
          {
            id: recentTx.id,
            type: "transaction" as const,
            label: `${recentTx.reference} · ${recentTx.counterpartyName}`,
            detail: `${formatCurrency(recentTx.amountCents, recentTx.currency)} (${recentTx.status})`,
            href: "/transactions",
          },
        ]
      : []),
  ];

  return {
    fullText: `Here is your simulated FinCore summary: ${walletList}. ${
      primaryWallet && primaryWallet.heldCents > 0
        ? `Your primary wallet currently has ${formatCurrency(
            primaryWallet.heldCents,
            primaryWallet.currency
          )} on temporary hold.`
        : ""
    } ${
      recentTx
        ? `Your most recent transaction is ${recentTx.reference} (${recentTx.counterpartyName}) for ${formatCurrency(
            recentTx.amountCents,
            recentTx.currency
          )}, status: ${recentTx.status}.`
        : ""
    } You can also ask me about pending/failed transactions, disputes, or (in an Operations role) risk alerts and reconciliation.`,
    sources,
    dataExplanation: `Summarized ${snapshot.wallets.length} simulated wallet record(s) and the most recent transaction from ${snapshot.transactions.length} total records.`,
  };
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      reject(abortErr);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      reject(abortErr);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export const mockFinCoreAssistantProvider: AiAssistantProvider = {
  name: "Deterministic Mock Provider",
  async *streamResponse({
    prompt,
    snapshot,
    signal,
    simulateUnavailable = false,
  }): AsyncGenerator<AssistantStreamChunk, void, unknown> {
    if (signal.aborted) {
      const err = new Error("Request cancelled.");
      err.name = "AbortError";
      throw err;
    }

    if (simulateUnavailable) {
      await waitWithAbort(60, signal);
      throw new AppError(
        "AI_PROVIDER_UNAVAILABLE",
        "The AI assistant provider is currently unavailable. All core banking and dashboard features remain fully usable."
      );
    }

    const { fullText, sources, dataExplanation } = buildGroundedAnswer(
      prompt,
      snapshot
    );
    const words = fullText.split(" ");
    const chunkSize = 4;

    for (let i = 0; i < words.length; i += chunkSize) {
      await waitWithAbort(35, signal);
      const slice = words.slice(i, i + chunkSize).join(" ");
      const prefix = i === 0 ? "" : " ";
      yield {
        textDelta: prefix + slice,
        providerName: this.name,
      };
    }

    yield {
      textDelta: "",
      done: true,
      sources,
      dataExplanation,
      providerName: this.name,
    };
  },
};

export function isAiFeatureEnabledByEnv(): boolean {
  return process.env.NEXT_PUBLIC_AI_ENABLED !== "false";
}

