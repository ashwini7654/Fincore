-- =============================================================================
-- Migration 003: Complete API Persistence Tables for FinCore REST API
-- =============================================================================
-- Adds tables required by PostgresFinCoreRepository and persistent auth/webhook
-- workflows without modifying checksum-tracked migrations 001 or 002.
-- Money precision: NUMERIC(19, 4) everywhere (NEVER float/double precision).
-- =============================================================================

-- Transfers (API transfer lifecycle records linked to wallets & beneficiaries)
CREATE TABLE IF NOT EXISTS transfers (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL DEFAULT 'tenant_alpha',
  reference         TEXT NOT NULL UNIQUE,
  source_wallet_id  TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  beneficiary_id    TEXT NOT NULL REFERENCES beneficiaries(id) ON DELETE RESTRICT,
  amount            NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency          CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  description       TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'reversed')),
  idempotency_key   TEXT UNIQUE,
  failure_reason    TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transfers_source_wallet ON transfers (source_wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transfers_status ON transfers (status);

-- Refunds (linked to payment_intents & wallets)
CREATE TABLE IF NOT EXISTS refunds (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL DEFAULT 'tenant_alpha',
  payment_intent_id  TEXT NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
  wallet_id          TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  amount             NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency           CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  reason             TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refunds_payment_intent ON refunds (payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_refunds_wallet ON refunds (wallet_id, created_at DESC);

-- Reversals (1:1 max reversal per transfer enforced by UNIQUE constraint)
CREATE TABLE IF NOT EXISTS reversals (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL DEFAULT 'tenant_alpha',
  transfer_id  TEXT NOT NULL UNIQUE REFERENCES transfers(id) ON DELETE RESTRICT,
  wallet_id    TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  amount       NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency     CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('completed')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reversals_wallet ON reversals (wallet_id, created_at DESC);

-- Statements
CREATE TABLE IF NOT EXISTS statements (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL DEFAULT 'tenant_alpha',
  wallet_id        TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  period           TEXT NOT NULL,
  currency         CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  opening_balance  NUMERIC(19, 4) NOT NULL,
  total_credits    NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  total_debits     NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  closing_balance  NUMERIC(19, 4) NOT NULL,
  entry_count      INTEGER NOT NULL DEFAULT 0 CHECK (entry_count >= 0),
  generated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_statements_wallet_period ON statements (wallet_id, period DESC);

-- AI Request Metadata (NO secrets or raw sensitive prompt content)
CREATE TABLE IF NOT EXISTS ai_runs (
  id                 TEXT PRIMARY KEY,
  correlation_id     TEXT NOT NULL,
  prompt_id          TEXT NOT NULL,
  prompt_version     TEXT NOT NULL,
  provider           TEXT NOT NULL,
  model              TEXT NOT NULL,
  outcome            TEXT NOT NULL CHECK (outcome IN ('success', 'fallback_success', 'error', 'disabled')),
  attempts           INTEGER NOT NULL CHECK (attempts >= 0),
  latency_ms         INTEGER NOT NULL CHECK (latency_ms >= 0),
  prompt_tokens      INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens  INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens       INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  used_fallback      BOOLEAN NOT NULL DEFAULT FALSE,
  error_code         TEXT,
  prompt_char_count  INTEGER NOT NULL DEFAULT 0 CHECK (prompt_char_count >= 0),
  actor_role         TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_runs_correlation ON ai_runs (correlation_id);
CREATE INDEX IF NOT EXISTS idx_ai_runs_outcome_created ON ai_runs (outcome, created_at DESC);

-- Allow disputes to store a generic reference_id (payment intent or transfer ID)
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS reference_id TEXT;
ALTER TABLE disputes DROP CONSTRAINT IF EXISTS chk_disputes_target_present;
ALTER TABLE disputes
  ADD CONSTRAINT chk_disputes_target_present
  CHECK (
    transaction_id IS NOT NULL
    OR payment_intent_id IS NOT NULL
    OR (reference_id IS NOT NULL AND char_length(trim(reference_id)) > 0)
  );
CREATE INDEX IF NOT EXISTS idx_disputes_reference_id ON disputes (reference_id);

-- Identity & Auth persistence tables (ready for AuthStore PG adapter)
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL DEFAULT 'tenant_alpha',
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('customer', 'support_agent', 'ops_analyst', 'finance_admin', 'platform_admin')),
  mfa_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked', 'disabled')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_tenant_email ON users (tenant_id, lower(email));

CREATE TABLE IF NOT EXISTS auth_sessions (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  family_id          TEXT NOT NULL,
  revoked_at         TIMESTAMPTZ,
  reauth_at          TIMESTAMPTZ,
  expires_at         TIMESTAMPTZ NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_family ON auth_sessions (family_id);

-- Webhook event deduplication table
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id      TEXT PRIMARY KEY,
  provider      TEXT NOT NULL,
  event_type    TEXT NOT NULL,
  payload_hash  TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('processed', 'ignored', 'failed')),
  received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Agentic workflow checkpoint persistence
CREATE TABLE IF NOT EXISTS workflow_checkpoints (
  workflow_id   TEXT PRIMARY KEY,
  current_step  TEXT NOT NULL,
  status        TEXT NOT NULL,
  state_json    JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
