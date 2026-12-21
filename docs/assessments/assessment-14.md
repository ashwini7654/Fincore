# Assessment 14 — Secure Deployment, Recovery & AI Observability

**Status:** Implemented & Config/Test-Validated  
**Branch:** `feat/assessment-14-deployment-observability`

---

## 1. Deployment Hardening Checklist

- [x] Separate production template: [`.env.production.example`](../../.env.production.example) (zero real secrets)
- [x] TLS 1.2/1.3 reverse proxy: [`infra/nginx/fincore.conf`](../../infra/nginx/fincore.conf) (HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `client_max_body_size 1m`, rate limiting)
- [x] `/metrics` restricted to private scraping subnets inside Nginx (`10.0.0.0/8`, `172.16.0.0/12`)
- [x] Non-root containers + internal DB network (delivered in Assessment 09)
- [x] Encrypted backup assumptions + SHA-256 integrity verification on restore

## 2. RPO / RTO Targets & Recovery

| Target | Value (Simulated Staging) | Mechanism |
|---|---|---|
| **RPO** (max data loss) | `15 minutes` (scheduled dumps / WAL archiving) | Automated `db-backup` + checksums |
| **RTO** (max recovery time) | `30 minutes` | Verified `db-restore` + immutable container tag redeploy |

### Rollback Procedure
1. **App rollback:** Redeploy previous immutable tag `fincore-<prev-sha8>` (`docker compose up -d`).
2. **DB rollback:** Never mutate posted ledger entries; restore from verified checksummed backup OR apply forward compensating reversal migration.
3. **AI rollback / Kill-switch:** Set `AI_ENABLED=false` and restart `api` / `analytics` — core wallet, ledger, and payment endpoints stay `200 operational`.

---

## 3. Observability & Alert Rules (`infra/observability/`)

- **Prometheus scrape config:** [prometheus.yml](../../infra/observability/prometheus.yml) (`api:4000/metrics`, `analytics:8000/metrics`)
- **Alert rules:** [alerts.yml](../../infra/observability/alerts.yml) (`HighApiErrorRate`, `TransferFailureSpike`, `LlmFallbackSurge`, `PromptInjectionBlockSpike`, `AiTokenBudgetHigh`)
- **Optional overlay:** [docker-compose.observability.yml](../../infra/observability/docker-compose.observability.yml) (Prometheus `:9090` + Grafana `:3001`)
- **Zero-PII structured logs:** [telemetry.ts](../../apps/api/src/observability/telemetry.ts) redacts tokens, API keys, DB URLs, emails, account numbers, and raw prompt bodies.

---

## 4. Exact Local Verification Commands (PowerShell)

```powershell
# 1. Run API observability, PII redaction & AI kill-switch tests
Set-Location E:\Assesment\02_Fincore\apps\api
npm.cmd test

# 2. Test backup & restore scripts (safe dry-run)
Set-Location E:\Assesment\02_Fincore
.\infra\scripts\db-backup.ps1 -DryRun
.\infra\scripts\db-restore.ps1 -BackupFile "backups\sample.sql" -DryRun

# 3. Validate observability YAML configs
apps\analytics\.venv\Scripts\python.exe -c "import yaml, glob; [yaml.safe_load(open(f)) for f in glob.glob('infra/observability/*.yml')]; print('Observability YAML OK')"

# 4. Probe local observability endpoints (when api is running)
Invoke-RestMethod http://localhost:4000/health
Invoke-RestMethod http://localhost:4000/metrics
```

