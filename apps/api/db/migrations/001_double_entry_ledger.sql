-- =============================================================================
-- Migration 001: FinCore Double-Entry Ledger Core Schema
-- =============================================================================
-- Money precision: NUMERIC(19, 4) everywhere (NEVER float/double precision).
-- Immutability: ledger_entries and audit_logs reject UPDATE and DELETE via triggers.
-- Double-entry invariant: deferred constraint trigger verifies SUM(debits) = SUM(credits)
-- and at least 2 entries for every posted transaction at COMMIT time.
-- =============================================================================

CREATE TABLE IF NOT EXISTS accounts (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  owner_id       TEXT NOT NULL,
  holder_name    TEXT NOT NULL CHECK (char_length(trim(holder_name)) >= 2),
  email          TEXT NOT NULL,
  account_type   TEXT NOT NULL CHECK (account_type IN ('personal', 'business', 'system')),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'closed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounts_tenant_status ON accounts (tenant_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_tenant_email ON accounts (tenant_id, lower(email));

CREATE TABLE IF NOT EXISTS wallets (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  wallet_name    TEXT NOT NULL CHECK (char_length(trim(wallet_name)) >= 2),
  currency       CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  account_mask   TEXT NOT NULL,
  balance        NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (balance >= 0),
  held_balance   NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (held_balance >= 0),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'closed')),
  is_simulated   BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulated = TRUE),
  version        BIGINT NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_wallets_held_lte_balance CHECK (held_balance <= balance)
);

CREATE INDEX IF NOT EXISTS idx_wallets_tenant_account ON wallets (tenant_id, account_id);
CREATE INDEX IF NOT EXISTS idx_wallets_currency ON wallets (currency);

CREATE TABLE IF NOT EXISTS beneficiaries (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  name           TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  institution    TEXT NOT NULL CHECK (char_length(trim(institution)) >= 2),
  account_mask   TEXT NOT NULL,
  currency       CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  verified       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_tenant_account ON beneficiaries (tenant_id, account_id);

CREATE TABLE IF NOT EXISTS payment_intents (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL,
  wallet_id          TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  amount             NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  refunded_amount    NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (refunded_amount >= 0),
  currency           CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  merchant_name      TEXT NOT NULL,
  description        TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('requires_confirmation', 'succeeded', 'cancelled', 'failed')),
  idempotency_key    TEXT UNIQUE,
  provider_event_id  TEXT UNIQUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_payment_intents_refund_cap CHECK (refunded_amount <= amount)
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_tenant_wallet ON payment_intents (tenant_id, wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_intents_status ON payment_intents (status);

CREATE TABLE IF NOT EXISTS transactions (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL,
  reference          TEXT NOT NULL UNIQUE,
  idempotency_key    TEXT UNIQUE,
  tx_type            TEXT NOT NULL CHECK (tx_type IN ('deposit', 'transfer', 'payment', 'refund', 'reversal', 'fee', 'settlement')),
  status             TEXT NOT NULL CHECK (status IN ('pending', 'posted', 'failed', 'reversed')),
  currency           CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  description        TEXT NOT NULL,
  reversal_of_tx_id  TEXT UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
  created_by         TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted_at          TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_transactions_tenant_created ON transactions (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions (status);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  transaction_id  TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  wallet_id       TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  entry_type      TEXT NOT NULL CHECK (entry_type IN ('debit', 'credit')),
  amount          NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency        CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  description     TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries (transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_wallet_created ON ledger_entries (wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tenant ON ledger_entries (tenant_id);

CREATE TABLE IF NOT EXISTS holds (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  wallet_id       TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  transaction_id  TEXT REFERENCES transactions(id) ON DELETE RESTRICT,
  amount          NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency        CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('active', 'captured', 'released', 'expired')),
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_holds_wallet_status ON holds (wallet_id, status);

CREATE TABLE IF NOT EXISTS settlements (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL,
  provider_name      TEXT NOT NULL,
  provider_batch_id  TEXT NOT NULL UNIQUE,
  settlement_date    DATE NOT NULL,
  currency           CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  ledger_count       INTEGER NOT NULL CHECK (ledger_count >= 0),
  provider_count     INTEGER NOT NULL CHECK (provider_count >= 0),
  ledger_total       NUMERIC(19, 4) NOT NULL,
  provider_total     NUMERIC(19, 4) NOT NULL,
  difference         NUMERIC(19, 4) NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('pending', 'matched', 'discrepancy', 'failed')),
  notes              TEXT NOT NULL DEFAULT '',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_settlements_tenant_date ON settlements (tenant_id, settlement_date DESC);

CREATE TABLE IF NOT EXISTS disputes (
  id                 TEXT PRIMARY KEY,
  tenant_id          TEXT NOT NULL,
  wallet_id          TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  transaction_id     TEXT REFERENCES transactions(id) ON DELETE RESTRICT,
  payment_intent_id  TEXT REFERENCES payment_intents(id) ON DELETE RESTRICT,
  amount             NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency           CHAR(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP')),
  reason             TEXT NOT NULL,
  description        TEXT NOT NULL CHECK (char_length(trim(description)) >= 10),
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved', 'rejected')),
  resolution_note    TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_disputes_target_present CHECK (transaction_id IS NOT NULL OR payment_intent_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_disputes_tenant_status ON disputes (tenant_id, status);

CREATE TABLE IF NOT EXISTS audit_logs (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  actor_id        TEXT NOT NULL,
  actor_role      TEXT NOT NULL,
  action          TEXT NOT NULL,
  entity_type     TEXT NOT NULL,
  entity_id       TEXT NOT NULL,
  correlation_id  TEXT NOT NULL,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);

-- -----------------------------------------------------------------------------
-- Immutability Triggers: ledger_entries & audit_logs are append-only
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable: % operations are forbidden. Post a reversal entry instead.',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- Double-Entry Balance Invariant Trigger (checked at COMMIT)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION assert_posted_transaction_balanced()
RETURNS TRIGGER AS $$
DECLARE
  v_tx_id TEXT;
  v_status TEXT;
  v_entry_count INTEGER;
  v_debits NUMERIC(19, 4);
  v_credits NUMERIC(19, 4);
  v_currency_count INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'ledger_entries' THEN
    v_tx_id := NEW.transaction_id;
  ELSE
    v_tx_id := NEW.id;
  END IF;

  SELECT status INTO v_status FROM transactions WHERE id = v_tx_id;
  IF v_status IS NULL OR v_status <> 'posted' THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN entry_type = 'debit' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE 0 END), 0),
    COUNT(DISTINCT currency)
  INTO v_entry_count, v_debits, v_credits, v_currency_count
  FROM ledger_entries
  WHERE transaction_id = v_tx_id;

  IF v_entry_count < 2 THEN
    RAISE EXCEPTION 'Double-entry invariant violated for tx %: expected >= 2 entries, got %',
      v_tx_id, v_entry_count
      USING ERRCODE = '23514';
  END IF;

  IF v_currency_count <> 1 THEN
    RAISE EXCEPTION 'Double-entry currency mismatch for tx %', v_tx_id
      USING ERRCODE = '23514';
  END IF;

  IF v_debits <> v_credits THEN
    RAISE EXCEPTION 'Unbalanced ledger transaction %: debits (%) <> credits (%)',
      v_tx_id, v_debits, v_credits
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_balanced ON ledger_entries;
CREATE CONSTRAINT TRIGGER trg_ledger_entries_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION assert_posted_transaction_balanced();

DROP TRIGGER IF EXISTS trg_transactions_balanced ON transactions;
CREATE CONSTRAINT TRIGGER trg_transactions_balanced
  AFTER INSERT OR UPDATE OF status ON transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION assert_posted_transaction_balanced();

