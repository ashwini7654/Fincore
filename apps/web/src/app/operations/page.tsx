import { OperationsDashboard } from "@/components/operations/operations-dashboard";

export default function OperationsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Operations Dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Role-restricted view for risk alerts, dispute triage, and simulated
          provider reconciliation.
        </p>
      </div>
      <OperationsDashboard />
    </div>
  );
}

