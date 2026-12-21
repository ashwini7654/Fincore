"use client";

import { AlertCircle, CheckCircle2, Info, Send } from "lucide-react";
import React, { useState } from "react";
import { toSafeErrorMessage } from "@/lib/errors";
import { useFinCore } from "@/lib/fincore-context";
import { formatCurrency } from "@/lib/format";
import { transferSchema } from "@/lib/schemas";
import type { Transaction } from "@/lib/types";

export function TransferForm() {
  const { wallets, beneficiaries, submitTransfer } = useFinCore();

  const [sourceWalletId, setSourceWalletId] = useState(wallets[0]?.id ?? "");
  const [beneficiaryId, setBeneficiaryId] = useState(beneficiaries[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [simulateFailure, setSimulateFailure] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdTx, setCreatedTx] = useState<Transaction | null>(null);

  const selectedWallet = wallets.find((w) => w.id === sourceWalletId);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setSubmitError(null);
    setCreatedTx(null);

    const parsed = transferSchema.safeParse({
      sourceWalletId,
      beneficiaryId,
      amount,
      description,
      simulateFailure,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      const tx = await submitTransfer(parsed.data);
      setCreatedTx(tx);
      setAmount("");
      setDescription("");
      setSimulateFailure(false);
    } catch (error) {
      setSubmitError(toSafeErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
        <p>
          Client-side Zod validation runs here for quick feedback. Authoritative
          balance checks, idempotency keys, and atomic double-entry ledger
          enforcement will live in <strong>apps/api</strong> (Assessments 02
          &amp; 07).
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="transfer-wallet"
              className="block text-sm font-medium text-slate-800"
            >
              Source wallet
            </label>
            <select
              id="transfer-wallet"
              value={sourceWalletId}
              onChange={(e) => setSourceWalletId(e.target.value)}
              aria-invalid={Boolean(fieldErrors.sourceWalletId)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="">Select a wallet</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatCurrency(w.availableCents, w.currency)} Simulated)
                </option>
              ))}
            </select>
            {fieldErrors.sourceWalletId ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {fieldErrors.sourceWalletId}
              </p>
            ) : selectedWallet ? (
              <p className="mt-1 text-xs text-slate-500">
                Available Simulated Balance:{" "}
                {formatCurrency(selectedWallet.availableCents, selectedWallet.currency)}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="transfer-beneficiary"
              className="block text-sm font-medium text-slate-800"
            >
              Beneficiary
            </label>
            <select
              id="transfer-beneficiary"
              value={beneficiaryId}
              onChange={(e) => setBeneficiaryId(e.target.value)}
              aria-invalid={Boolean(fieldErrors.beneficiaryId)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="">Select a beneficiary</option>
              {beneficiaries.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} &middot; {b.institution} ({b.currency})
                </option>
              ))}
            </select>
            {fieldErrors.beneficiaryId ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {fieldErrors.beneficiaryId}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="transfer-amount"
              className="block text-sm font-medium text-slate-800"
            >
              Amount ({selectedWallet?.currency ?? "USD"})
            </label>
            <input
              id="transfer-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 125.50"
              aria-invalid={Boolean(fieldErrors.amount)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {fieldErrors.amount ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {fieldErrors.amount}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="transfer-memo"
              className="block text-sm font-medium text-slate-800"
            >
              Memo / reference note
            </label>
            <input
              id="transfer-memo"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Monthly sandbox invoice"
              aria-invalid={Boolean(fieldErrors.description)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {fieldErrors.description ? (
              <p className="mt-1 text-xs text-rose-700" role="alert">
                {fieldErrors.description}
              </p>
            ) : null}
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={simulateFailure}
            onChange={(e) => setSimulateFailure(e.target.checked)}
            className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
          />
          Simulate provider failure (verifies failed transaction state &amp; safe error handling)
        </label>

        {submitError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        ) : null}

        {createdTx ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <div>
              <p className="font-medium">
                Simulated transfer submitted ({createdTx.reference})
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                {formatCurrency(createdTx.amountCents, createdTx.currency)} to{" "}
                {createdTx.counterpartyName} is now{" "}
                <strong>{createdTx.status}</strong>.
              </p>
            </div>
          </div>
        ) : null}

        <div className="pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {submitting ? "Submitting..." : "Send simulated transfer"}
          </button>
        </div>
      </form>
    </div>
  );
}

