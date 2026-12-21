"use client";

import { Lock, Scale, ShieldAlert, Workflow } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { useFinCore } from "@/lib/fincore-context";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type { DisputeStatus, RiskAlertStatus, UserRole } from "@/lib/types";

const OPERATIONS_ROLES: UserRole[] = [
  "ops_analyst",
  "finance_admin",
  "platform_admin",
];

export function OperationsDashboard() {
  const {
    role,
    setRole,
    riskAlerts,
    disputes,
    reconciliations,
    updateRiskAlertStatus,
    updateDisputeStatus,
  } = useFinCore();

  const isAuthorized = OPERATIONS_ROLES.includes(role);

  if (!isAuthorized) {
    return (
      <section
        role="alert"
        className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-950"
      >
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold">
              Operations access required
            </h2>
            <p className="mt-1 text-sm text-amber-900">
              Your current simulated role is <strong>{role}</strong>. Risk
              alerts, the dispute triage queue, and provider reconciliation are
              restricted to{" "}
              <code>ops_analyst</code>, <code>finance_admin</code>, or{" "}
              <code>platform_admin</code>.
            </p>
            <p className="mt-2 text-xs text-amber-800">
              Note: In Assessment 01 this is a UI-level role boundary demo.
              Server-side JWT/RBAC authorization will be enforced in{" "}
              <code>apps/api</code> in Assessment 04.
            </p>
            <button
              type="button"
              onClick={() => setRole("ops_analyst")}
              className="mt-4 rounded-lg bg-amber-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-900 focus:outline-none focus:ring-2 focus:ring-amber-600"
            >
              Switch simulated role to Operations Analyst
            </button>
          </div>
        </div>
      </section>
    );
  }

  const openAlerts = riskAlerts.filter(
    (a) => a.status === "open" || a.status === "investigating"
  ).length;
  const openDisputes = disputes.filter(
    (d) => d.status === "open" || d.status === "under_review"
  ).length;
  const discrepancyCount = reconciliations.filter(
    (r) => r.status === "discrepancy"
  ).length;

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <ShieldAlert className="h-4 w-4 text-orange-600" aria-hidden="true" />
            Active risk alerts
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{openAlerts}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Decision support only — not proof of fraud.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Scale className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            Dispute queue
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{openDisputes}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Open or under review (synthetic).
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Workflow className="h-4 w-4 text-rose-600" aria-hidden="true" />
            Reconciliation variances
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {discrepancyCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Simulated clearing batches with mismatch.
          </p>
        </div>
      </div>

      {/* Risk alerts */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Risk alerts (decision support)
          </h2>
          <p className="text-xs text-slate-500">
            Synthetic velocity and timeout flags awaiting analyst review.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {riskAlerts.map((alert) => (
            <div
              key={alert.id}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">
                    {alert.id}
                  </span>
                  <StatusBadge status={alert.severity} />
                  <StatusBadge status={alert.status} />
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    Score: {alert.score}/100
                  </span>
                </div>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {alert.ruleName} &middot; {alert.accountMask}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">{alert.summary}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Detected {formatDateTime(alert.detectedAt)}
                </p>
              </div>
              <div className="shrink-0">
                <label htmlFor={`alert-status-${alert.id}`} className="sr-only">
                  Update status for {alert.id}
                </label>
                <select
                  id={`alert-status-${alert.id}`}
                  value={alert.status}
                  onChange={(e) =>
                    updateRiskAlertStatus(
                      alert.id,
                      e.target.value as RiskAlertStatus
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  <option value="open">Open</option>
                  <option value="investigating">Investigating</option>
                  <option value="dismissed">Dismissed</option>
                  <option value="escalated">Escalated</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Dispute queue */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Dispute triage queue
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Case</th>
                <th scope="col" className="px-4 py-3">Customer</th>
                <th scope="col" className="px-4 py-3">Reason</th>
                <th scope="col" className="px-4 py-3 text-right">Amount</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {disputes.map((d) => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                    {d.id}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-800">
                    {d.customerName}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{d.reason}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">
                    {formatCurrency(d.amountCents, d.currency)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <label htmlFor={`dispute-status-${d.id}`} className="sr-only">
                      Update dispute {d.id} status
                    </label>
                    <select
                      id={`dispute-status-${d.id}`}
                      value={d.status}
                      onChange={(e) =>
                        updateDisputeStatus(
                          d.id,
                          e.target.value as DisputeStatus
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    >
                      <option value="open">Open</option>
                      <option value="under_review">Under Review</option>
                      <option value="resolved">Resolved</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reconciliation overview */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Reconciliation overview
          </h2>
          <p className="text-xs text-slate-500">
            Ledger totals compared against simulated provider settlement batches.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Provider</th>
                <th scope="col" className="px-4 py-3">Date</th>
                <th scope="col" className="px-4 py-3 text-right">Ledger</th>
                <th scope="col" className="px-4 py-3 text-right">Provider</th>
                <th scope="col" className="px-4 py-3 text-right">Variance</th>
                <th scope="col" className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reconciliations.map((rec) => (
                <tr key={rec.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {rec.providerName}
                    </p>
                    <p className="text-xs text-slate-500">{rec.notes}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                    {rec.settlementDate}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-slate-800">
                    {formatCurrency(rec.ledgerTotalCents, rec.currency)}
                    <span className="block text-[11px] text-slate-400">
                      {rec.ledgerCount} txns
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-slate-800">
                    {formatCurrency(rec.providerTotalCents, rec.currency)}
                    <span className="block text-[11px] text-slate-400">
                      {rec.providerCount} txns
                    </span>
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${
                      rec.differenceCents === 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {formatCurrency(rec.differenceCents, rec.currency)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={rec.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

