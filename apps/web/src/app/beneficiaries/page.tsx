import { BeneficiaryManager } from "@/components/customer/beneficiary-manager";

export default function BeneficiariesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Beneficiaries
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage synthetic recipients for simulated wallet transfers.
        </p>
      </div>
      <BeneficiaryManager />
    </div>
  );
}

