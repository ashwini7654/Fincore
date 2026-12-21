# Assessment 06 — FastAPI Risk Analytics & AI Model/Retrieval Service

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-06-fastapi-risk-analytics`  
**Service:** `apps/analytics` (Python 3.13, FastAPI, Pydantic v2, HTTPX, pytest)

> **Decision-Support Disclaimer:** Every risk endpoint and anomaly explanation explicitly returns a notice clarifying that **risk scores and anomaly flags are decision support only, not proof of fraud**. All data is synthetic.

---

## 1. Endpoints Delivered

### Health, Readiness & Observability
- `GET /health` — Liveness probe with version & simulated-mode metadata
- `GET /ready` — Readiness probe reporting AI provider & bounded concurrency limit
- `GET /metrics` — Operational counters (`requests_total`, `fallback_total`, `error_total`, `rate_limited_total`, `retrieval_degraded_total`, `avg_latency_ms`, `total_tokens`) — zero secrets or prompt text

### Risk Analytics (`/api/v1/risk/...`)
- `POST /api/v1/risk/velocity` — Sliding-window transaction velocity check (`Decimal` volume, peak tx count, threshold flag, 0–100 score)
- `POST /api/v1/risk/patterns` — Detects amount spikes (`>= 3x` baseline), repeated failed attempts, and off-hours UTC bursts (`00:00–04:59 UTC`)
- `GET /api/v1/risk/flags` — Operations-only synthetic risk flags (`403` for `customer`)
- `GET /api/v1/risk/report` — Operations-only summary report (`severity_breakdown`, `top_flagged_wallets`)

### AI Model & Grounded Retrieval Service (`/api/v1/ai/...`)
- `POST /api/v1/ai/query` — Tenant- and role-scoped grounded Q&A returning `confidence`, `evidence` metadata, `is_verified_fact: false`, `retrieval_degraded`, `used_fallback`, `latency_ms`, and `token_usage`
- `POST /api/v1/ai/explain-anomaly` — Operations-only anomaly narrative generator distinguishing generated guidance from verified ledger facts

---

## 2. Resilience & Architecture (`app/ai_service/`)

- **Dependency injection** via `create_app(ai_runtime=...)` and FastAPI `Depends(get_ai_runtime)`
- **Provider & retriever abstractions** (`ModelProviderProtocol`, `RetrieverProtocol`) with deterministic offline mocks (`deterministic-mock-v1`)
- **Bounded concurrency** via `asyncio.Semaphore(max_concurrency)`
- **Timeouts & bounded retries** via `asyncio.wait_for(...)` + exponential backoff
- **Graceful degradation & fallback**:
  - Retriever outage sets `retrieval_degraded: true` and returns safe empty evidence
  - Model outage/timeout falls back to `deterministic-mock-v1-fallback` with reduced confidence when `ai_fallback_enabled=true`
- **Rate limiting** (`SlidingWindowRateLimiter` -> `429`)
- **Safe exception handlers** returning structured JSON + `correlation_id` (no stack traces)

---

## 3. Verification Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore\apps\analytics
.\.venv\Scripts\Activate.ps1

# Automated pytest + HTTPX suite
pytest -v

# Risk scoring benchmark
$env:PYTHONPATH = "."
python scripts/benchmark_risk.py

# Start FastAPI locally (http://localhost:8000/docs)
uvicorn app.main:app --reload --port 8000
```

### Sample API Calls (PowerShell)
```powershell
Invoke-RestMethod http://localhost:8000/health
Invoke-RestMethod http://localhost:8000/ready
Invoke-RestMethod http://localhost:8000/metrics

Invoke-RestMethod http://localhost:8000/api/v1/risk/report `
  -Headers @{ "X-User-Role" = "ops_analyst" }

Invoke-RestMethod -Method Post http://localhost:8000/api/v1/ai/query `
  -Headers @{ "Content-Type" = "application/json"; "X-User-Role" = "customer" } `
  -Body '{"query":"What is the dispute policy?","tenant_id":"tenant_alpha","top_k":2}'
```

### Benchmark Output (Verified Locally — Python 3.13.1)
```text
Sample velocity: peak=10, score=100, severity=critical
Sample patterns: score=95, flags=3, notice_present=True
Benchmark (2,000 velocity checks): 21.93 ms
Benchmark (2,000 pattern checks) : 30.00 ms
```
