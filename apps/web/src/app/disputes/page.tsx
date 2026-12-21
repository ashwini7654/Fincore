import { DisputePanel } from "@/components/customer/dispute-panel";

export default function DisputesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Disputes
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Open and track simulated transaction dispute cases.
        </p>
      </div>
      <DisputePanel />
    </div>
  );
}

