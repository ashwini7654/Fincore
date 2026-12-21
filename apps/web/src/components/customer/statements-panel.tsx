"use client";

import { Download, FileText } from "lucide-react";
import { useMemo } from "react";
import { useFinCore } from "@/lib/fincore-context";
import { buildTransactionsCsv, formatCurrency } from "@/lib/format";

export function StatementsPanel() {
  const { statements, transactions } = useFinCore();

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.direction === "debit" && tx.status !== "failed") {
        map.set(tx.category, (map.get(tx.category) ?? 0) + tx.amountCents);
      }
    }
    const entries = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    const max = entries[0]?.[1] ?? 1;
    return entries.map(([category, amountCents]) => ({
      category,
      amountCents,
      percent: Math.max(6, Math.round((amountCents / max) * 100)),
    }));
  }, [transactions]);

  const handleExportCsv = () => {
    const csv = buildTransactionsCsv(transactions);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "fincore-simulated-statement.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Monthly simulated statements
          </h2>
          <p className="text-xs text-slate-500">
            CSV exports neutralize formula characters and tag all rows as
            synthetic data.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export simulated CSV
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {statements.map((stmt) => (
          <article
            key={stmt.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center gap-2 text-indigo-600">
              <FileText className="h-4 w-4" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">
                {stmt.periodLabel}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {stmt.transactionCount} simulated entries &middot; {stmt.currency}
            </p>
            <dl className="mt-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Opening (Simulated)</dt>
                <dd className="font-medium text-slate-800">
                  {formatCurrency(stmt.openingBalanceCents, stmt.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Credits</dt>
                <dd className="font-medium text-emerald-700">
                  +{formatCurrency(stmt.totalCreditsCents, stmt.currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Debits</dt>
                <dd className="font-medium text-slate-800">
                  -{formatCurrency(stmt.totalDebitsCents, stmt.currency)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-semibold">
                <dt className="text-slate-900">Closing (Simulated)</dt>
                <dd className="text-slate-900">
                  {formatCurrency(stmt.closingBalanceCents, stmt.currency)}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-slate-900">
          Simulated debit breakdown by category
        </h3>
        <div className="mt-4 space-y-3">
          {categoryTotals.map((item) => (
            <div key={item.category}>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium text-slate-700">{item.category}</span>
                <span className="text-slate-600">
                  {formatCurrency(item.amountCents, "USD")}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${item.percent}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

