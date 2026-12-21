import { StatementsPanel } from "@/components/customer/statements-panel";

export default function StatementsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Reports &amp; Statements
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Review monthly simulated balances, debit categories, and export
          synthetic CSV statements.
        </p>
      </div>
      <StatementsPanel />
    </div>
  );
}

