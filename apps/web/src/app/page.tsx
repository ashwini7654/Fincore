"use client";

import { ArrowRight, RefreshCw } from "lucide-react";
import Link from "next/link";
import { BalanceCard } from "@/components/customer/balance-card";
import { TransactionTable } from "@/components/customer/transaction-table";
import { ErrorState, LoadingState } from "@/components/ui/state-panels";
import { useFinCore } from "@/lib/fincore-context";

export default function CustomerOverviewPage() {
  const {
    wallets,
    transactions,
    disputes,
    beneficiaries,
    isLoading,
    isError,
    error,
    retryLoad,
    setSimulateLoadFailure,
  } = useFinCore();

  if (isLoading) {
    return <LoadingState label="Loading your simulated FinCore dashboard..." />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Could not load dashboard"
        error={error}
        onRetry={retryLoad}
      />
    );
  }

  const openDisputes = disputes.filter(
    (d) => d.status === "open" || d.status === "under_review"
  ).length;
  const pendingCount = transactions.filter((t) => t.status === "pending").length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Customer Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Simulated wallet balances, recent activity, and quick access to
            transfers, disputes, and statements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulateLoadFailure(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Test error state
          </button>
          <Link
            href="/transfers"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            New simulated transfer
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Wallet cards */}
      <section aria-labelledby="wallets-heading">
        <h2
          id="wallets-heading"
          className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500"
        >
          Wallets (Simulated Balances)
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {wallets.map((wallet) => (
            <BalanceCard key={wallet.id} wallet={wallet} />
          ))}
        </div>
      </section>

      {/* Summary strip */}
      <section
        aria-label="Account summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <Link
          href="/transactions"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300"
        >
          <p className="text-xs font-medium text-slate-500">Pending transactions</p>
          <p className="mt-1 text-2xl font-bold text-amber-800">{pendingCount}</p>
        </Link>
        <Link
          href="/beneficiaries"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300"
        >
          <p className="text-xs font-medium text-slate-500">Saved beneficiaries</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {beneficiaries.length}
          </p>
        </Link>
        <Link
          href="/disputes"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300"
        >
          <p className="text-xs font-medium text-slate-500">Active disputes</p>
          <p className="mt-1 text-2xl font-bold text-indigo-700">{openDisputes}</p>
        </Link>
      </section>

      {/* Recent transactions */}
      <section aria-labelledby="recent-tx-heading">
        <div className="mb-3 flex items-center justify-between">
          <h2
            id="recent-tx-heading"
            className="text-sm font-semibold uppercase tracking-wide text-slate-500"
          >
            Recent transactions
          </h2>
          <Link
            href="/transactions"
            className="text-xs font-medium text-indigo-700 hover:underline"
          >
            View all history
          </Link>
        </div>
        <TransactionTable transactions={transactions} compact />
      </section>
    </div>
  );
}
