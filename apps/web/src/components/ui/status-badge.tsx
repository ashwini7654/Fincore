import type {
  DisputeStatus,
  ReconciliationStatus,
  RiskAlertStatus,
  RiskSeverity,
  TransactionStatus,
} from "@/lib/types";

type BadgeVariant =
  | TransactionStatus
  | DisputeStatus
  | RiskSeverity
  | RiskAlertStatus
  | ReconciliationStatus;

const BADGE_STYLES: Record<BadgeVariant, { label: string; classes: string }> = {
  // Transaction states
  pending: {
    label: "Pending",
    classes: "bg-amber-100 text-amber-900 border-amber-200",
  },
  completed: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
  failed: {
    label: "Failed",
    classes: "bg-rose-100 text-rose-900 border-rose-200",
  },
  reversed: {
    label: "Reversed",
    classes: "bg-indigo-100 text-indigo-900 border-indigo-200",
  },
  // Dispute states
  open: {
    label: "Open",
    classes: "bg-amber-100 text-amber-900 border-amber-200",
  },
  under_review: {
    label: "Under Review",
    classes: "bg-sky-100 text-sky-900 border-sky-200",
  },
  resolved: {
    label: "Resolved",
    classes: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
  rejected: {
    label: "Rejected",
    classes: "bg-slate-200 text-slate-800 border-slate-300",
  },
  // Risk severities
  low: {
    label: "Low",
    classes: "bg-slate-100 text-slate-700 border-slate-200",
  },
  medium: {
    label: "Medium",
    classes: "bg-amber-100 text-amber-900 border-amber-200",
  },
  high: {
    label: "High",
    classes: "bg-orange-100 text-orange-900 border-orange-200",
  },
  critical: {
    label: "Critical",
    classes: "bg-rose-100 text-rose-900 border-rose-200",
  },
  // Risk alert statuses
  investigating: {
    label: "Investigating",
    classes: "bg-sky-100 text-sky-900 border-sky-200",
  },
  dismissed: {
    label: "Dismissed",
    classes: "bg-slate-100 text-slate-600 border-slate-200",
  },
  escalated: {
    label: "Escalated",
    classes: "bg-rose-100 text-rose-900 border-rose-200",
  },
  // Reconciliation statuses
  matched: {
    label: "Matched",
    classes: "bg-emerald-100 text-emerald-900 border-emerald-200",
  },
  discrepancy: {
    label: "Discrepancy",
    classes: "bg-rose-100 text-rose-900 border-rose-200",
  },
  pending_provider: {
    label: "Pending Provider",
    classes: "bg-amber-100 text-amber-900 border-amber-200",
  },
};

export function StatusBadge({ status }: { status: BadgeVariant }) {
  const style = BADGE_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.classes}`}
    >
      {style.label}
    </span>
  );
}

