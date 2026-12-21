"use client";

import { PlusCircle } from "lucide-react";
import React, { useState } from "react";
import { EmptyState } from "@/components/ui/state-panels";
import { StatusBadge } from "@/components/ui/status-badge";
import { useFinCore } from "@/lib/fincore-context";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { disputeSchema } from "@/lib/schemas";

const DISPUTE_REASONS = [
  "Unauthorized transaction",
  "Duplicate charge",
  "Incorrect amount",
  "Service not received",
  "Pending hold expired",
] as const;

export function DisputePanel() {
  const { transactions, disputes, createDispute } = useFinCore();
  const [transactionId, setTransactionId] = useState(transactions[0]?.id ?? "");
  const [reason, setReason] = useState<(typeof DISPUTE_REASONS)[number]>(
    "Duplicate charge"
  );
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setErrors({});
    setNotice(null);

    const parsed = disputeSchema.safeParse({
      transactionId,
      reason,
      description,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }

    const created = createDispute(parsed.data);
    setNotice(`Dispute ${created.id} opened for ${created.transactionRef}.`);
    setDescription("");
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-1">
        <h2 className="text-base font-semibold text-slate-900">
          Open a simulated dispute
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Submit a synthetic dispute case to track review progress.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="dispute-tx"
              className="block text-xs font-medium text-slate-700"
            >
              Transaction
            </label>
            <select
              id="dispute-tx"
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              aria-invalid={Boolean(errors.transactionId)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="">Select transaction</option>
              {transactions.map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {tx.reference} &middot; {tx.counterpartyName} (
                  {formatCurrency(tx.amountCents, tx.currency)})
                </option>
              ))}
            </select>
            {errors.transactionId ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {errors.transactionId}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="dispute-reason"
              className="block text-xs font-medium text-slate-700"
            >
              Reason
            </label>
            <select
              id="dispute-reason"
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as (typeof DISPUTE_REASONS)[number])
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              {DISPUTE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dispute-desc"
              className="block text-xs font-medium text-slate-700"
            >
              Description
            </label>
            <textarea
              id="dispute-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what happened with this simulated transaction..."
              aria-invalid={Boolean(errors.description)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {errors.description ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {errors.description}
              </p>
            ) : null}
          </div>

          {notice ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {notice}
            </p>
          ) : null}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            Submit dispute
          </button>
        </form>
      </section>

      <section className="space-y-3 lg:col-span-2">
        {disputes.length === 0 ? (
          <EmptyState
            title="No disputes filed"
            description="Open a dispute from the form if you need to investigate a simulated charge."
          />
        ) : (
          disputes.map((d) => (
            <article
              key={d.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs text-slate-500">
                    {d.id} &middot; Ref {d.transactionRef}
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {d.reason}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {formatCurrency(d.amountCents, d.currency)}
                  </span>
                  <StatusBadge status={d.status} />
                </div>
              </div>
              <p className="mt-2 text-sm text-slate-600">{d.description}</p>
              <p className="mt-2 text-xs text-slate-400">
                Updated {formatDateTime(d.updatedAt)}
              </p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}

