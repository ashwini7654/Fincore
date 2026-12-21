"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/state-panels";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type { Transaction, TransactionStatus } from "@/lib/types";

const STATUS_FILTERS: { value: "all" | TransactionStatus; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "reversed", label: "Reversed" },
];

export function TransactionTable({
  transactions,
  compact = false,
}: {
  transactions: Transaction[];
  compact?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TransactionStatus>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== "all" && tx.status !== statusFilter) return false;
      if (!query) return true;
      return (
        tx.reference.toLowerCase().includes(query) ||
        tx.counterpartyName.toLowerCase().includes(query) ||
        tx.description.toLowerCase().includes(query) ||
        tx.category.toLowerCase().includes(query)
      );
    });
  }, [transactions, search, statusFilter]);

  const displayed = compact ? filtered.slice(0, 5) : filtered;
  const selectedTx = transactions.find((t) => t.id === selectedId);

  return (
    <div className="space-y-4">
      {!compact ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="tx-search" className="sr-only">
              Search transactions
            </label>
            <input
              id="tx-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, counterparty, memo..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="tx-status-filter" className="text-xs font-medium text-slate-600">
              Status
            </label>
            <select
              id="tx-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | TransactionStatus)
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              {STATUS_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {displayed.length === 0 ? (
        <EmptyState
          title="No matching transactions"
          description="Try clearing your search or choosing a different transaction status."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Reference
                </th>
                <th scope="col" className="px-4 py-3">
                  Counterparty
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Date
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Amount (Simulated)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayed.map((tx) => (
                <tr
                  key={tx.id}
                  tabIndex={0}
                  onClick={() => setSelectedId(tx.id === selectedId ? null : tx.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(tx.id === selectedId ? null : tx.id);
                    }
                  }}
                  aria-selected={tx.id === selectedId}
                  className={`cursor-pointer transition-colors hover:bg-slate-50 focus:bg-indigo-50/50 focus:outline-none ${
                    tx.id === selectedId ? "bg-indigo-50/60" : ""
                  }`}
                >
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">
                    {tx.reference}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {tx.counterpartyName}
                    </p>
                    <p className="text-xs text-slate-500">{tx.description}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={tx.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {formatDateTime(tx.createdAt)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${
                      tx.direction === "credit"
                        ? "text-emerald-700"
                        : "text-slate-900"
                    }`}
                  >
                    {tx.direction === "credit" ? "+" : "-"}
                    {formatCurrency(tx.amountCents, tx.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedTx ? (
        <aside
          aria-label="Selected transaction details"
          className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs text-indigo-700">
                {selectedTx.reference} &middot; {selectedTx.category}
              </p>
              <h3 className="font-semibold text-slate-900">
                {selectedTx.counterpartyName}
              </h3>
            </div>
            <StatusBadge status={selectedTx.status} />
          </div>
          <p className="mt-2 text-slate-700">{selectedTx.description}</p>
          {selectedTx.failureReason ? (
            <p className="mt-2 rounded bg-rose-100 px-2.5 py-1.5 text-xs font-medium text-rose-900">
              Failure detail: {selectedTx.failureReason}
            </p>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}

