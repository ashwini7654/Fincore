# Assessment 02 — Financial REST APIs

**Status:** Implemented (Express REST APIs v1 + LLM Orchestration + Supertest Suite)  
**Branch:** `feat/assessment-02-financial-apis`  
**Service:** `apps/api` (Node.js, Express, TypeScript, Zod, Vitest, Supertest)

> **Simulated Environment:** All records, accounts, wallets, transfers, payment intents, refunds, reversals, disputes, and statements are synthetic in-memory fixtures for Assessment 02. Persistent PostgreSQL double-entry ledger storage replaces the repository implementation in Assessment 03.

---

## 1. Scope Delivered

### Versioned Financial REST APIs (`/api/v1/...`)
All responses use a consistent JSON envelope with `correlationId`, `apiVersion: "v1"`, `simulated: true`, and `pagination` metadata on list endpoints.

| Resource | Endpoints | Highlights |
|---|---|---|
| **Accounts** | `GET /api/v1/accounts`, `GET /:id`, `POST /`, `PATCH /:id` | Status/type filters, pagination |
| **Wallets** | `GET /api/v1/wallets`, `GET /:id`, `POST /`, `PATCH /:id/status` | Currency/status filters; freeze/activate restricted to ops/admin |
| **Beneficiaries** | `GET /api/v1/beneficiaries`, `GET /:id`, `POST /`, `DELETE /:id` | Synthetic last-4 validation |
| **Transfers** | `GET /api/v1/transfers`, `GET /:id`, `POST /` | `Idempotency-Key` deduplication, currency match, frozen-wallet & balance checks |
| **Payment Intents** | `GET /api/v1/payment-intents`, `GET /:id`, `POST /`, `POST /:id/confirm`, `POST /:id/cancel` | State-machine guards & idempotency |
| **Refunds** | `GET /api/v1/refunds`, `GET /:id`, `POST /` | Refund ceiling check against remaining amount |
| **Reversals** | `GET /api/v1/reversals`, `GET /:id`, `POST /` | Prevents double reversal & restores simulated wallet balance |
| **Disputes** | `GET /api/v1/disputes`, `GET /:id`, `POST /`, `PATCH /:id/status` | Status resolution restricted to `ops_analyst`, `finance_admin`, `platform_admin` |
| **Statements** | `GET /api/v1/statements`, `GET /:id`, `POST /generate` | Period filter (`YYYY-MM`) & generated summary |

### AI & Agentic Engineering Extension (`/api/v1/ai/...`)
- `GET /api/v1/ai/prompts` — Lists versioned prompt templates (`id`, `version`, `owner`, `maxTokens`, `outputSchemaVersion`).
- `POST /api/v1/ai/assist` — Validates input with Zod, builds grounded context from synthetic repository records, calls the configured LLM provider with timeout (`AI_REQUEST_TIMEOUT_MS`), token cap (`AI_MAX_TOKENS`), bounded exponential backoff retries (`AI_MAX_RETRIES`), and strict structured output validation (`aiStructuredOutputSchema`). Falls back to the deterministic mock provider when `AI_FALLBACK_TO_MOCK=true`.
- `GET /api/v1/ai/runs` — Operations-only (`ops_analyst`, `finance_admin`, `platform_admin`) audit metadata view (filterable by `correlationId` / `outcome`). Never stores raw prompt text, secrets, or user credentials.

---

## 2. Module Architecture

```text
apps/api/src/
├── app.ts                          # Express app factory (DI for config, repo, LLM provider)
├── index.ts                        # Server bootstrap + graceful SIGINT/SIGTERM shutdown
├── config/env.ts                   # Server-side config loader (secrets stay server-only)
├── domain/types.ts                 # Shared domain contracts
├── lib/
│   ├── errors.ts                   # Typed AppError hierarchy + sensitive-text redactor
│   ├── logger.ts                   # Structured JSON logger with key redaction
│   ├── pagination.ts               # Zod pagination schema & helper
│   └── response.ts                 # Standard { data, meta } / { error } helpers
├── middleware/
│   ├── auth-context.ts             # Simulated x-user-role boundary (JWT in Assessment 04)
│   ├── correlation-id.ts           # Accepts/generates X-Correlation-Id & X-Request-Id
│   ├── error-handler.ts            # Safe Zod/JSON/AppError/500 handler
│   └── validate.ts                 # Body/query Zod validation middleware
├── repositories/
│   ├── fincore.repository.ts       # Async persistence boundary for PostgreSQL swap (A03)
│   └── in-memory.repository.ts     # Seeded synthetic store
├── modules/                        # 9 modular REST routers under /api/v1
└── ai/
    ├── prompts.ts                  # Versioned prompt registry
    ├── schemas.ts                  # Strict input & structured output Zod schemas
    ├── provider.ts                 # Mock + OpenAI-compatible HTTP provider adapters
    ├── orchestrator.ts             # Retries, backoff, timeout, fallback & metadata logging
    └── ai.routes.ts                # /api/v1/ai endpoints
```

---

## 3. Design Decisions & Trade-offs

| Decision | Rationale | Trade-off / Next Step |
|---|---|---|
| **Async `FinCoreRepository` interface** | Clean seam so PostgreSQL + transactions drop in with minimal route changes. | In-memory data resets on restart until Assessment 03. |
| **Header-based `x-user-role` context** | Enables automated testing of authorization boundaries now without blocking on auth infra. | Replaced by signed JWTs, refresh/revocation, and MFA in Assessment 04. |
| **Versioned prompts + strict output schema** | Treats prompts as reviewed artifacts and prevents untrusted raw model text from leaking to clients. | Adds small parsing overhead when hosted models return non-JSON text. |
| **Bounded retry + deterministic mock fallback** | Survives transient 429/5xx/timeouts and keeps local dev & CI independent of paid LLM keys. | `usedFallback: true` is always surfaced explicitly so callers know when mock fallback ran. |
| **Metadata-only AI run logging** | Exposes `correlationId`, `attempts`, `latencyMs`, `tokenUsage`, and `outcome` while avoiding sensitive prompt retention. | Full-text prompt debugging requires an opt-in redacted trace store later. |

---

## 4. Environment Configuration (`.env.example`)

Key server-side placeholders added/used:
- `API_PORT=4000`, `API_CORS_ORIGIN=http://localhost:3000`
- `AI_ENABLED=true`, `AI_PROVIDER=mock` (`mock` or `openai-compatible`)
- `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (server-side only; never returned in API responses)
- `AI_REQUEST_TIMEOUT_MS=10000`, `AI_MAX_TOKENS=512`, `AI_MAX_RETRIES=2`, `AI_RETRY_BASE_DELAY_MS=150`, `AI_FALLBACK_TO_MOCK=true`

---

## 5. Setup & Verification Steps

```powershell
Set-Location E:\Assesment\02_Fincore\apps\api

npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

### Sample `/api/v1` Verification (PowerShell)

```powershell
# Health check
Invoke-RestMethod http://localhost:4000/health

# List wallets with pagination
Invoke-RestMethod "http://localhost:4000/api/v1/wallets?currency=USD&page=1&limit=10"

# Create idempotent simulated transfer
Invoke-RestMethod -Method Post http://localhost:4000/api/v1/transfers `
  -Headers @{ "Idempotency-Key" = "demo-key-001"; "Content-Type" = "application/json" } `
  -Body '{"sourceWalletId":"wal_usd_01","beneficiaryId":"ben_01","amountCents":2500,"currency":"USD","description":"Local API check"}'

# Call versioned AI orchestration endpoint (deterministic mock by default)
Invoke-RestMethod -Method Post http://localhost:4000/api/v1/ai/assist `
  -Headers @{ "X-Correlation-Id" = "demo-corr-001"; "Content-Type" = "application/json" } `
  -Body '{"promptId":"fincore.transaction-summary","question":"Summarize wallet wal_usd_01","walletId":"wal_usd_01"}'

# Inspect persisted AI run metadata (requires ops/admin role)
Invoke-RestMethod "http://localhost:4000/api/v1/ai/runs?correlationId=demo-corr-001" `
  -Headers @{ "X-User-Role" = "ops_analyst" }
```

### Known Limitations
- Persistence is in-memory until Assessment 03 (PostgreSQL double-entry ledger).
- Identity/RBAC uses simulated request headers until Assessment 04 (JWT/MFA/audit trails).
- Transfer concurrency locking and full double-entry accounting are delivered in Assessments 03 & 07.

