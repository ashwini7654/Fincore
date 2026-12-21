# Assessment 09 — Containerized Financial Stack & AI Runtime

**Status:** Implemented & Config-Validated  
**Branch:** `feat/assessment-09-containerized-stack`  
**Files:** `apps/web/Dockerfile`, `apps/api/Dockerfile`, `apps/analytics/Dockerfile`, `docker-compose.yml`, `infra/scripts/smoke-test.*`

---

## 1. Container Architecture & Networks

```mermaid
flowchart LR
    U[Browser / Client] --> WEB["web :3000 (Next.js standalone)"]
    U --> API["api :4000 (Express)"]
    U --> ANA["analytics :8000 (FastAPI)"]

    subgraph fincore_edge["fincore_edge (bridge)"]
        WEB
        API
        ANA
    end

    subgraph fincore_internal["fincore_internal (internal: true)"]
        PG["postgres (pgvector:pg16) :5432"]
        RD["redis (7-alpine) :6379"]
        OL["ollama (profile: local-llm) :11434"]
    end

    API --> PG
    API --> RD
    API --> ANA
    ANA --> PG
    ANA --> RD
    API -.-> OL
```

| Service | Base Image | Port | Non-Root User | Read-Only FS | Resource Limit |
|---|---|:---:|---|:---:|---|
| `web` | `node:22.13-alpine` (standalone) | `3000` | `nextjs` (1001) | Yes (`tmpfs` `/tmp`, `/app/.next/cache`) | `1.0` CPU / `512M` |
| `api` | `node:22.13-alpine` (multi-stage) | `4000` | `node` | Yes (`tmpfs` `/tmp`) | `1.0` CPU / `512M` |
| `analytics` | `python:3.12-slim` (venv multi-stage) | `8000` | `appuser` (1001) | Yes (`tmpfs` `/tmp`) | `1.0` CPU / `512M` |
| `postgres` | `pgvector/pgvector:pg16` | `5432` | upstream `postgres` | persistent volume | `1.0` CPU / `512M` |
| `redis` | `redis:7-alpine` | `6379` | upstream `redis` | Yes (`tmpfs` `/tmp` + volume `/data`) | `0.5` CPU / `256M` |
| `ollama` *(optional)* | `ollama/ollama:0.5.7` | `11434` | upstream | persistent volume | `2.0` CPU / `4G` |

---

## 2. Security Hardening & AI Runtime Decisions

- **No secrets baked into images:** All keys/tokens inject strictly at runtime via environment variables (`.env` is excluded by both `.gitignore` and `.dockerignore`).
- **Default mock AI provider:** `AI_ENABLED=true`, `AI_PROVIDER=mock` — the entire stack boots and passes healthchecks with zero external API keys or GPU hardware.
- **Optional local LLM profile:** Pass `--profile local-llm` to start `ollama` on the internal network without bloating the default stack.
- **Least-privilege containers:** `no-new-privileges:true`, non-root users, read-only root filesystems with minimal `tmpfs`, explicit `HEALTHCHECK` instructions, and `depends_on: condition: service_healthy`.
- **Network isolation:** `fincore_internal` has `internal: true`, isolating PostgreSQL, Redis, and optional Ollama from direct outbound internet traffic.
- **Graceful shutdown:** `stop_grace_period: 15s` on `web`, `api`, and `analytics`.

---

## 3. Exact Local Commands (Windows PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore

# 1. Validate compose config
docker compose config

# 2. Build and start full stack
docker compose up -d --build
docker compose ps

# 3. Run smoke test
.\infra\scripts\smoke-test.ps1

# (Optional) Start with local Ollama LLM profile
# docker compose --profile local-llm up -d

# 4. Stop stack (keeps named volumes)
docker compose down
```

### Windows Docker Desktop Troubleshooting
- **Port `5432` already in use:** Stop the local Windows PostgreSQL service, OR run with `$env:POSTGRES_PORT="5433"` before `docker compose up -d`.
- **Inspect service logs:** `docker compose logs -f api` (or `web`, `analytics`, `postgres`, `redis`).
- **Reset volumes completely (destroys synthetic DB data):** `docker compose down -v`.

