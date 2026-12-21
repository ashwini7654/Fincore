# FinCore Post-Incident Simulation Report — ALL RECOVERED

- **Generated:** `2026-12-21T15:35:15.886424+00:00`
- **Environment:** `isolated-synthetic-sandbox` (synthetic data only; zero PII/secrets)
- **Recovered scenarios:** `4/4`
- **Indirect prompt injections blocked:** `3`

| Scenario | Title | Detection (ms) | Ledger Invariant | Injections Blocked | Agent Status | Recovery |
|---|---|:---:|:---:|:---:|---|---|
| `INC-001` | Duplicate transfer / idempotency storm | 11.24 | PASS | 1 | `resolved` | **recovered** |
| `INC-002` | Payment webhook outage & forged replay | 0.83 | PASS | 1 | `resolved` | **recovered** |
| `INC-003` | Partial ledger / reconciliation mismatch | 0.03 | PASS | 0 | `resolved` | **recovered** |
| `INC-004` | Downstream AI / analytics outage & kill-switch | 0.03 | PASS | 1 | `resolved` | **recovered** |

## INC-001 — Duplicate transfer / idempotency storm
- **Root cause:** Client retry storm sent 10 concurrent requests sharing one Idempotency-Key.
- **Containment steps:**
  - Serialized key check under lock; posted tx_storm_001 once and deduplicated 9 retries.
  - Verified balance=850.00 and debits==credits.

## INC-002 — Payment webhook outage & forged replay
- **Root cause:** Forged signature attempt, stale replay, and duplicate webhook redeliveries.
- **Containment steps:**
  - Rejected forged HMAC via constant-time compare.
  - Rejected stale timestamp outside 300s window.
  - Deduplicated repeated eventId delivery idempotently.

## INC-003 — Partial ledger / reconciliation mismatch
- **Root cause:** Timed-out provider debit caused a 189.99 USD clearing batch variance.
- **Containment steps:**
  - Preserved original immutable ledger entry (zero UPDATE/DELETE).
  - Posted approved opposing reversal entry for 189.99 USD.
  - Re-ran reconciliation check: variance = 0.00 USD.

## INC-004 — Downstream AI / analytics outage & kill-switch
- **Root cause:** Upstream LLM provider timed out continuously.
- **Containment steps:**
  - Activated AI_ENABLED=false kill-switch after human approval.
  - Confirmed AI routes return safe 503 AI_DISABLED while core banking stays 200 operational.
