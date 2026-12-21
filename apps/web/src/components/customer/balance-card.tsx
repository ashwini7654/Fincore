import { Wallet as WalletIcon } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { Wallet } from "@/lib/types";

export function BalanceCard({ wallet }: { wallet: Wallet }) {
  return (
    <article
      aria-label={`${wallet.name} simulated balance card`}
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
            Simulated Balance
          </span>
          <h3 className="mt-2 text-sm font-semibold text-slate-900">
            {wallet.name}
          </h3>
          <p className="text-xs text-slate-500">
            {wallet.currency} &middot; {wallet.accountMask}
          </p>
        </div>
        <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
          <WalletIcon className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>

      <p className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
        {formatCurrency(wallet.balanceCents, wallet.currency)}
      </p>

      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
        <span>
          Available:{" "}
          <strong className="font-semibold text-slate-800">
            {formatCurrency(wallet.availableCents, wallet.currency)}
          </strong>
        </span>
        {wallet.heldCents > 0 ? (
          <span className="text-amber-800">
            Hold: {formatCurrency(wallet.heldCents, wallet.currency)}
          </span>
        ) : (
          <span className="text-emerald-700">Active</span>
        )}
      </div>
    </article>
  );
}

