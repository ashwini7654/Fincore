export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
      <span className="mb-4 inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
        Simulated Environment &middot; Synthetic Data Only
      </span>
      <h1 className="text-4xl font-bold tracking-tight text-slate-900">
        FinCore
      </h1>
      <p className="mt-3 max-w-xl text-base text-slate-600">
        Digital Wallet, Ledger &amp; Payment Processing Platform — initial
        monorepo scaffold (Step 0). No assessment features have been implemented
        yet.
      </p>
      <div className="mt-8 grid w-full grid-cols-1 gap-4 text-left sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Web
          </p>
          <p className="mt-1 text-sm font-medium text-slate-900">
            Next.js App Router
          </p>
          <p className="mt-1 text-xs text-slate-500">Port 3000</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Core API
          </p>
          <p className="mt-1 text-sm font-medium text-slate-900">
            Express + TypeScript
          </p>
          <p className="mt-1 text-xs text-slate-500">GET /health &middot; 4000</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Analytics
          </p>
          <p className="mt-1 text-sm font-medium text-slate-900">
            FastAPI + Pydantic
          </p>
          <p className="mt-1 text-xs text-slate-500">GET /health &middot; 8000</p>
        </div>
      </div>
    </main>
  );
}

