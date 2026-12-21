"use client";

import { CheckCircle2, Clock, Plus, Trash2 } from "lucide-react";
import React, { useState } from "react";
import { EmptyState } from "@/components/ui/state-panels";
import { useFinCore } from "@/lib/fincore-context";
import { formatShortDate } from "@/lib/format";
import { beneficiarySchema } from "@/lib/schemas";
import type { CurrencyCode } from "@/lib/types";

export function BeneficiaryManager() {
  const { beneficiaries, addBeneficiary, removeBeneficiary } = useFinCore();
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [accountMask, setAccountMask] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("USD");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    setErrors({});
    setSavedMsg(null);

    const parsed = beneficiarySchema.safeParse({
      name,
      institution,
      accountMask,
      currency,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    const added = addBeneficiary(parsed.data);
    setSavedMsg(`Added synthetic beneficiary "${added.name}".`);
    setName("");
    setInstitution("");
    setAccountMask("");
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-1">
        <h2 className="text-base font-semibold text-slate-900">
          Add synthetic beneficiary
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Client-side validation only. Never enter real bank account numbers.
        </p>

        <form onSubmit={handleAdd} noValidate className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="ben-name"
              className="block text-xs font-medium text-slate-700"
            >
              Recipient name
            </label>
            <input
              id="ben-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Jordan Lee (Synthetic)"
              aria-invalid={Boolean(errors.name)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {errors.name ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="ben-institution"
              className="block text-xs font-medium text-slate-700"
            >
              Institution (mock)
            </label>
            <input
              id="ben-institution"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="e.g. Sandbox Trust Bank"
              aria-invalid={Boolean(errors.institution)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {errors.institution ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {errors.institution}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ben-mask"
                className="block text-xs font-medium text-slate-700"
              >
                Last 4 digits
              </label>
              <input
                id="ben-mask"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={accountMask}
                onChange={(e) => setAccountMask(e.target.value)}
                placeholder="1234"
                aria-invalid={Boolean(errors.accountMask)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              {errors.accountMask ? (
                <p className="mt-1 text-xs text-rose-700" role="alert">
                  {errors.accountMask}
                </p>
              ) : null}
            </div>
            <div>
              <label
                htmlFor="ben-currency"
                className="block text-xs font-medium text-slate-700"
              >
                Currency
              </label>
              <select
                id="ben-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </div>
          </div>

          {savedMsg ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {savedMsg}
            </p>
          ) : null}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add beneficiary
          </button>
        </form>
      </section>

      <section className="lg:col-span-2">
        {beneficiaries.length === 0 ? (
          <EmptyState
            title="No beneficiaries saved"
            description="Add a synthetic recipient on the left to start sending simulated transfers."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {beneficiaries.map((ben) => (
              <article
                key={ben.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {ben.name}
                      </h3>
                      <p className="text-xs text-slate-500">{ben.institution}</p>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {ben.currency}
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-xs text-slate-600">
                    {ben.accountMask}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      ben.verified ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {ben.verified ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {ben.verified ? "Verified (mock)" : "Pending check"}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      {formatShortDate(ben.addedAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeBeneficiary(ben.id)}
                      aria-label={`Remove ${ben.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

