# Assessment 01 — Financial Customer Frontend

**Status:** Implemented (Frontend + AI-assisted UX + Automated Tests)  
**Branch:** `feat/assessment-01-frontend`  
**Service:** `apps/web` (Next.js 15 App Router, React 19, TypeScript, Tailwind CSS)

> **Simulated Environment:** All balances, accounts, transactions, disputes, risk alerts, and reconciliation records in Assessment 01 are **synthetic fixtures** rendered purely for demonstration. No real funds, live payment rails, or banking credentials are used.

---

## 1. Scope Delivered

### Customer Dashboard (`apps/web/src/app/*`)
- **Overview (`/`)** — Multi-currency wallet cards clearly labeled **Simulated Balance**, summary strip (pending count, beneficiaries, active disputes), recent transactions, and a button to simulate a dashboard load error/retry.
- **Transfers (`/transfers`)** — Simulated transfer form with client-side Zod validation, available-balance boundary check, optional simulated provider failure toggle, and clear pending/failed feedback.
- **Beneficiaries (`/beneficiaries`)** — Create and remove synthetic beneficiaries with Zod validation (last 4 digits only) and verified/pending indicator.
- **Transactions (`/transactions`)** — Filterable/searchable history displaying all four required states (`pending`, `completed`, `failed`, `reversed`) with keyboard-selectable row detail panel.
- **Disputes (`/disputes`)** — Open new simulated disputes against existing transactions and track review status.
- **Statements (`/statements`)** — Monthly simulated opening/credit/debit/closing summaries, debit category breakdown bars, and safe CSV export (with formula-injection neutralization).

### Operations Dashboard (`/operations`)
- **Simulated role boundary** — Restricted to `ops_analyst`, `finance_admin`, and `platform_admin`. Customer and support roles see an access-required notice with no internal risk/reconciliation data rendered.
- **Risk alerts** — Decision-support score cards (explicitly labeled as *decision support, not proof of fraud*) with analyst triage status updates.
- **Dispute triage queue** — Status management table for open customer disputes.
- **Reconciliation overview** — Ledger vs. simulated provider batch comparison highlighting matched, discrepancy, and pending-provider items.

### AI & Agentic Engineering Extension (`FinCore Assistant`)
- Slide-over accessible dialog (`role="dialog"`, `aria-modal="true"`, Escape-to-close) launched from the top header.
- **Progressive streaming responses** via an `AsyncGenerator` interface (`mockFinCoreAssistantProvider`) when no live model provider is configured.
- **Request cancellation** (`Stop` button backed by `AbortController`).
- **Conversation history** with in-session persistence and clear-history control.
- **Grounded source references** linking directly to the wallets, transactions, disputes, risk alerts, or reconciliation items used, plus a **Data used** explanation string.
- **Feedback & corrections** — Users can mark answers **Helpful** or click **Needs correction** to save a Zod-validated correction note on the message.
- **Graceful degradation** — Includes both an **AI enabled** toggle (mirrors `NEXT_PUBLIC_AI_ENABLED`) and a **Simulate provider outage** toggle. Core dashboard workflows stay fully usable when AI is disabled or unavailable.
- **Role boundary enforcement** — The assistant excludes operations risk and reconciliation records when the active simulated role is `customer`.

---

## 2. Module Structure

```text
apps/web/src/
├── app/
│   ├── layout.tsx                   # Providers + AppShell
│   ├── globals.css
│   ├── page.tsx                     # Customer dashboard overview
│   ├── beneficiaries/page.tsx
│   ├── transfers/page.tsx
│   ├── transactions/page.tsx
│   ├── disputes/page.tsx
│   ├── statements/page.tsx
│   └── operations/page.tsx
├── components/
│   ├── assistant/fincore-assistant.tsx
│   ├── customer/
│   │   ├── balance-card.tsx
│   │   ├── beneficiary-manager.tsx
│   │   ├── dispute-panel.tsx
│   │   ├── statements-panel.tsx
│   │   ├── transaction-table.tsx
│   │   └── transfer-form.tsx
│   ├── layout/
│   │   ├── app-shell.tsx
│   │   └── providers.tsx
│   ├── operations/operations-dashboard.tsx
│   └── ui/
│       ├── state-panels.tsx
│       └── status-badge.tsx
├── lib/
│   ├── ai-provider.ts               # Streaming provider contract + deterministic mock
│   ├── data-service.ts              # Async repository boundary for TanStack Query
│   ├── errors.ts                    # AppError & safe message sanitizer
│   ├── fincore-context.tsx          # Session state store & simulated mutations
│   ├── fixtures.ts                  # Synthetic deterministic dataset
│   ├── format.ts                    # Currency, date, and CSV-safe formatters
│   ├── schemas.ts                   # Zod client-side validation schemas
│   └── types.ts                     # Shared TypeScript domain contracts
└── __tests__/
    ├── test-utils.tsx
    ├── customer-dashboard.test.tsx
    ├── transfer-form.test.tsx
    ├── operations-auth.test.tsx
    └── ai-assistant.test.tsx
```

---

## 3. Design Decisions & Trade-offs

| Decision | Rationale | Trade-off / Future Step |
|---|---|---|
| **Zod client-side schemas** | Instant, accessible field-level feedback and typed parsing. | Not a security boundary; authoritative server-side validation moves to `apps/api` in Assessment 02. |
| **TanStack Query + repository layer** | Standardizes loading/error/retry semantics now so swapping fixtures for REST calls is minimal. | Data currently resets on full browser refresh until backed by PostgreSQL in Assessment 03. |
| **Deterministic mock AI provider** | Reproducible tests, zero external API cost, and offline-safe demonstrations. | Real OpenAI-compatible provider adapter and prompt versioning follow in Assessments 02 & 10. |
| **UI-level simulated role switcher** | Demonstrates RBAC boundaries and assistant data scoping without blocking frontend review on auth infrastructure. | Real JWT sessions, refresh/revocation, MFA simulation, and server-side RBAC arrive in Assessment 04. |
| **Formula-safe CSV export** | Prefixes cells starting with `=`, `+`, `-`, `@`, tab, or CR to mitigate CSV formula injection. | Keeps spreadsheet opening safe while leaving exact synthetic figures visible. |
| **Safe error sanitizer (`toSafeErrorMessage`)** | Filters stack traces, bearer tokens, API key prefixes, and connection URLs before display. | Technical diagnostics belong in structured server logs (later assessments), not end-user alerts. |

---

## 4. Accessibility & Security Hygiene

- Semantic landmarks (`<header>`, `<nav aria-label="Main navigation">`, `<main id="main-content">`, `<aside role="dialog">`).
- Skip-to-main-content link, visible keyboard focus rings, Escape-to-close on the AI drawer, keyboard-selectable transaction rows (`Enter`/`Space`).
- Explicit `<label htmlFor>` associations, `aria-invalid` on invalid inputs, `role="alert"` for errors, and `role="status"` / `aria-live="polite"` for loading and streaming updates.
- No secrets, real account numbers, or raw stack traces exposed in UI or committed to source control.

---

## 5. Setup & Verification Steps

### Environment Variables (`.env.example`)
- `NEXT_PUBLIC_SIMULATED_MODE=true`
- `NEXT_PUBLIC_AI_ENABLED=true` (set to `false` to verify the UI when AI is completely disabled)
- `NEXT_PUBLIC_AI_PROVIDER=mock`

### Local Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore\apps\web

# Install dependencies (use npm.cmd if PowerShell blocks npm.ps1)
npm.cmd install

# Type check
npm.cmd run typecheck

# Run automated tests (Vitest + React Testing Library)
npm.cmd test

# Production build check
npm.cmd run build

# Start dev server (http://localhost:3000)
npm.cmd run dev
```

### Automated Test Coverage Summary
- **Main success path:** Wallet cards rendered with `Simulated Balance` labels; valid transfer submitted and shown as `pending`; AI assistant streams grounded summary with source references.
- **Invalid input:** Negative amount and short memo rejected by Zod in `TransferForm`; invalid error state shown accessibly.
- **Authorization / boundary cases:** Over-balance transfer blocked; `customer` role blocked from Operations dashboard and excluded from operations data in the AI assistant; switching to `ops_analyst` unlocks risk/dispute/reconciliation queues.
- **Failure paths:** Simulated dashboard fetch failure + safe error sanitizer stripping tokens/stack traces; simulated transfer provider failure with no debit; AI provider outage fallback and stream cancellation keeping core dashboard usable.

### Known Limitations
- State is in-memory per browser session; reloading resets synthetic records (persistent DB arrives in Assessment 03).
- Authentication and RBAC are simulated client-side until Assessment 04.
- Live LLM provider calls are deferred to Assessment 02 (`apps/api`) and Assessment 06 (`apps/analytics`).

