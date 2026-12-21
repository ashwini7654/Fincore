# Assessment 05 — Python Financial Calculations & AI Data Pipeline

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-05-python-calculations`  
**Service:** `apps/analytics` (Python 3.13, Pydantic v2, `Decimal`, `pytest`)

> **Simulated Data Only:** All sample datasets and financial inputs are synthetic. No binary floating-point (`float`) arithmetic is permitted for monetary values.

---

## 1. Exact `Decimal` Calculation Modules (`apps/analytics/app/calculations/`)

- **[rounding.py](../../apps/analytics/app/calculations/rounding.py)** — Strict parser rejecting `float` and `bool` inputs; explicit quantization helpers:
  - **`ROUND_HALF_EVEN` (banker's rounding):** Default for interest accrual, statement summaries, and reconciliation to prevent cumulative upward bias.
  - **`ROUND_HALF_UP` (commercial rounding):** Explicit default for customer-facing fee schedules where half-cents round up.
- **[fees.py](../../apps/analytics/app/calculations/fees.py)** — Percentage + fixed fee with optional `min_fee` / `max_fee` caps and net amount check.
- **[interest.py](../../apps/analytics/app/calculations/interest.py)** — Simple and daily compound interest on `Actual/365` or `Actual/360` basis.
- **[statements.py](../../apps/analytics/app/calculations/statements.py)** — Computes opening + credits − debits − fees from `posted` entries (ignoring `pending`/`failed`/`reversed`) and verifies closing-balance invariant.
- **[reconciliation.py](../../apps/analytics/app/calculations/reconciliation.py)** — Exact batch matching flagging `amount_mismatch`, `currency_mismatch`, `missing_in_provider`, and `missing_in_ledger`; rejects duplicate references.

---

## 2. Python AI Data & Knowledge Pipeline (`apps/analytics/app/pipeline/`)

Reproducible JSONL preparation pipeline for AI search, summarization, and decision support:
1. **Typed ingestion & validation** (`RawKnowledgeRecord` via Pydantic v2)
2. **Graceful malformed/empty handling** (skips invalid JSON, schema failures, and whitespace-only content while capturing structured `PipelineErrorRecord`s)
3. **Normalization & SHA-256 deduplication** (`tenant_id:source_ref:normalized_content`)
4. **Overlapping word-window chunking** with provenance (`source_ref`, `allowed_roles`, `dataset_version`, `content_hash`)
5. **Deterministic local embedding provider** (`mock-bow-64-v1`, 64-dim L2-normalized vectors) — zero external API keys required
6. **Idempotent retries & resumable checkpointing** — Bounded exponential backoff for `EmbeddingThrottledError`; failed records are excluded from the checkpoint so subsequent runs recover cleanly without re-embedding successful chunks.

### Sample Dataset Provenance (`data/fincore_knowledge_v1.jsonl`, version `1.0.0`)
Contains 6 synthetic JSONL lines designed to exercise every branch of the pipeline:
- 3 unique valid docs (`kn_001` dispute guide, `kn_002` fee schedule, `kn_003` ops-only reconciliation runbook)
- 1 duplicate event (`kn_002_dup`)
- 1 malformed JSON line (`{not-valid-json`)
- 1 empty-content record (`kn_empty`)

**Limitations:** Uses a deterministic hashed bag-of-tokens embedding model for reproducibility and offline testing; swap `EmbeddingProvider` for a hosted/local semantic embedding model in production.

---

## 3. Setup, Test & Benchmark Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore\apps\analytics

# Create & activate virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt

# Run automated pytest suite
pytest -v

# Run Decimal correctness & performance benchmark
$env:PYTHONPATH = "."
python scripts/benchmark_calculations.py
```

### Benchmark Output (Verified Locally — Python 3.13.1)
```text
Float 0.1 + 0.2  : 0.30000000000000004 (drift=True)
Decimal 0.1 + 0.2: Decimal('0.3') (exact=True)
Sample fee     : {'gross_amount': Decimal('100.00'), 'fee_amount': Decimal('2.80'), 'net_amount': Decimal('97.20'), 'currency': 'USD', 'rounding_used': 'HALF_UP', 'capped': False}
Sample interest: {'principal': Decimal('10000.00'), 'interest_earned': Decimal('37.05'), 'ending_balance': Decimal('10037.05'), 'days': 30, 'day_count_basis': 365, 'compound_daily': True, 'currency': 'USD', 'rounding_used': 'HALF_EVEN'}
Benchmark (10,000 fee calcs)     : 28.63 ms
Benchmark (10,000 interest calcs): 46.47 ms
```
