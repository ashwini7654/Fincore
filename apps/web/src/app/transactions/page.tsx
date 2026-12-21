"use client";

import { TransactionTable } from "@/components/customer/transaction-table";
import { useFinCore } from "@/lib/fincore-context";

export default function TransactionsPage() {
  const { transactions } = useFinCore();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Transaction History
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Filter synthetic transactions across pending, completed, failed, and
          reversed states. Select any row for details.
        </p>
      </div>
      <TransactionTable transactions={transactions} />
    </div>
  );
}

