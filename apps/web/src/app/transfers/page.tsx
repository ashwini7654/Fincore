import { TransferForm } from "@/components/customer/transfer-form";

export default function TransfersPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Simulated Transfers
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Initiate synthetic transfers between your simulated wallets and saved
          beneficiaries.
        </p>
      </div>
      <TransferForm />
    </div>
  );
}

