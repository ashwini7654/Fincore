# Assessment 03 — Double-Entry Ledger Database & `pgvector` Retrieval

**Status:** Implemented & Verified against live `pgvector/pgvector:pg16`  
**Branch:** `feat/assessment-03-ledger-database`  
**Service / Location:** `apps/api/db/`, `apps/api/src/db/`, `apps/api/src/rag/`

> **Simulated Data Only:** All seeded accounts, wallets, ledger entries, settlements, disputes, and policy documents are strictly synthetic.

---

## 1. PostgreSQL Connection (`docker-compose.yml`)

The root [docker-compose.yml](../../docker-compose.yml) runs `pgvector/pgvector:pg16` as container `fincore-postgres` on port `5432` with persistent volume `fincore_postgres_data` and a `pg_isready` health check.

Default local connection string (override in `.env`, never commit secrets):
```text
DATABASE_URL=postgresql://fincore:change_me_local_only@localhost:5432/fincore_db
```
> **Windows tip:** If a local Windows PostgreSQL service is already bound to port `5432`, start Docker Postgres on `5433` instead: set `POSTGRES_PORT=5433` and `DATABASE_URL=postgresql://fincore:change_me_local_only@localhost:5433/fincore_db`.

---

## 2. Schema & ER Summary

### Migration `001_double_entry_ledger.sql`
All monetary columns use **`NUMERIC(19, 4)`** (never `FLOAT`/`DOUBLE PRECISION`).

| Table | Purpose | Key Constraints & Guarantees |
|---|---|---|
| `accounts` | Customer, business, and system accounts | Unique `(tenant_id, lower(email))`, status CHECK |
| `wallets` | Multi-currency simulated wallets | `balance >= 0`, `held_balance >= 0`, `held_balance <= balance`, `is_simulated = TRUE`, optimistic `version` |
| `beneficiaries` | Saved payout recipients | FK to `accounts`, currency CHECK |
| `payment_intents` | Merchant payment lifecycle | `amount > 0`, `refunded_amount <= amount`, unique `idempotency_key` & `provider_event_id` |
| `transactions` | Financial event header | Unique `reference`, unique `idempotency_key`, self-FK `reversal_of_tx_id` (unique) |
| `ledger_entries` | Immutable debit/credit legs | `amount > 0`, **UPDATE/DELETE blocked by trigger**, **deferred COMMIT trigger enforces `SUM(debits) = SUM(credits)` & >= 2 entries** |
| `holds` | Active/captured/released reservations | `amount > 0`, status CHECK |
| `settlements` | Provider batch reconciliation | Unique `provider_batch_id`, `NUMERIC(19,4)` totals & difference |
| `disputes` | Case records | `CHECK (transaction_id IS NOT NULL OR payment_intent_id IS NOT NULL)` |
| `audit_logs` | Append-only audit trail | **UPDATE/DELETE blocked by trigger**, JSONB metadata + `correlation_id` |

### Migration `002_ai_vector_retrieval.sql` (`pgvector`)
Enables `CREATE EXTENSION IF NOT EXISTS vector;` and creates:
- `ai_documents` — source provenance (`source_ref`), `content_hash`, `doc_version`, `doc_type`, `access_scope`, `allowed_roles TEXT[]`, `embedding_version`, `is_revoked`, `deleted_at`, `retention_until`
- `ai_document_chunks` — overlapping text chunks with `embedding vector(64)`, duplicated access metadata for single-table pre-filtering, **GIN index on `allowed_roles`**, partial active indexes, and **HNSW cosine index** (`vector_cosine_ops`)

---

## 3. Concurrency, Precision & AI Retrieval Design Decisions

- **Deadlock-safe locking:** `postBalancedTransaction` sorts all unique `wallet_id` values lexicographically before executing `SELECT ... FOR UPDATE`, eliminating lock-order inversion deadlocks under concurrent transfers.
- **Exact decimal arithmetic:** [decimal.ts](../../apps/api/src/db/decimal.ts) uses `BigInt` scaled by `10_000n` to match `NUMERIC(19, 4)` with zero IEEE-754 float rounding errors (e.g., `0.10 + 0.20 = 0.3000`).
- **Immutability by database law:** Both `ledger_entries` and `audit_logs` reject `UPDATE`/`DELETE` via PostgreSQL triggers; corrections post new opposing entries via `reversePostedTransaction`.
- **Database-level double-entry guarantee:** A `DEFERRABLE INITIALLY DEFERRED` constraint trigger checks balance equality at `COMMIT` so even raw SQL scripts cannot commit an unbalanced posted transaction.
- **Tenant & role isolation in RAG:** Every similarity query filters simultaneously on `tenant_id`, `$role = ANY(allowed_roles)`, matching `embedding_version`, `is_revoked = FALSE`, `deleted_at IS NULL`, and valid `retention_until` window.
- **Deterministic local embeddings:** `DeterministicMockEmbeddingProvider` produces reproducible L2-normalized 64-dim vectors so `pgvector` tests run with zero paid API keys. Re-indexing automatically replaces chunks and increments `doc_version` when `content_hash` changes.
- **Idempotent migration runner:** [migrate.ts](../../apps/api/src/db/migrate.ts) records SHA-256 checksums in `schema_migrations`, executes each file inside a transaction, and rejects tampered already-applied migrations.

---

## 4. Commands to Start Postgres, Migrate, Seed & Test (PowerShell)

```powershell
# 1. Start PostgreSQL (pgvector:pg16) + Redis 7
Set-Location E:\Assesment\02_Fincore
docker compose up -d
docker compose ps

# 2. Install API deps, run migrations & idempotent synthetic seed
Set-Location E:\Assesment\02_Fincore\apps\api
npm.cmd install
npm.cmd run db:migrate
npm.cmd run db:seed

# 3. Typecheck, run PostgreSQL + pgvector automated tests, and build
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

### Quick SQL Sanity Check
```powershell
docker exec fincore-postgres psql -U fincore -d fincore_db -c "\dt" -c "SELECT wallet_id, entry_type, amount FROM ledger_entries LIMIT 6;"
```
