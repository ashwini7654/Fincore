# FinCore — Digital Wallet, Ledger & Payment Processing Platform

A simulated digital finance platform built incrementally across all **15 mandatory FinCore assessments** (including every matching AI & Agentic Engineering extension).

> **Simulated Data Only:** No real funds, live payment rails, or real banking credentials are used anywhere in this repository. All balances, accounts, and transactions are synthetic.

## Architecture Overview

```text
.
├── apps/
│   ├── web/                 # Next.js 15 App Router + TypeScript + Tailwind CSS (port 3000)
│   ├── api/                 # Node.js + Express + TypeScript core API (port 4000)
│   └── analytics/           # Python 3 + FastAPI + Pydantic risk/AI service (port 8000)
├── ai/                      # Versioned prompts, agent definitions, schemas & golden evals
├── docs/
│   ├── assessments/         # Per-assessment docs (assessment-01.md .. assessment-15.md)
│   ├── api/                 # OpenAPI 3.1, exported FastAPI schema, MCP schemas, Postman
│   └── incidents/           # Post-incident simulation reports and runbooks
├── infra/
│   ├── nginx/               # Hardened TLS reverse-proxy config
│   ├── observability/       # Prometheus, alert rules, Grafana compose overlay
│   └── scripts/             # Smoke tests & checksummed DB backup/restore scripts
├── scripts/                 # AI evals, OpenAPI validator, incident simulation runner
└── docker-compose.yml       # Full stack: web, api, analytics, pgvector:pg16, redis:7
```

## Quick Start

```powershell
Copy-Item .env.example .env
# Optional on Windows if local Postgres uses 5432: $env:POSTGRES_PORT = "5433"
docker compose up -d --build
docker compose ps
```

*(See individual service docs in `docs/assessments/` for local dev commands, venv setup, and tests.)*

## Assessments 00–15 Completion Index

- [x] **Step 0** — Initial monorepo scaffold
- [x] **Assessment 01** — Financial customer frontend (`docs/assessments/assessment-01.md`)
- [x] **Assessment 02** — Financial REST APIs (`docs/assessments/assessment-02.md`)
- [x] **Assessment 03** — Double-entry ledger database (`docs/assessments/assessment-03.md`)
- [x] **Assessment 04** — Financial identity and authorization (`docs/assessments/assessment-04.md`)
- [x] **Assessment 05** — Python financial calculations (`docs/assessments/assessment-05.md`)
- [x] **Assessment 06** — FastAPI risk analytics (`docs/assessments/assessment-06.md`)
- [x] **Assessment 07** — Transfer consistency engine (`docs/assessments/assessment-07.md`)
- [x] **Assessment 08** — Payment and notification integrations (`docs/assessments/assessment-08.md`)
- [x] **Assessment 09** — Containerized financial stack (`docs/assessments/assessment-09.md`)
- [x] **Assessment 10** — Git and change governance (`docs/assessments/assessment-10.md`)
- [x] **Assessment 11** — Secure financial CI/CD (`docs/assessments/assessment-11.md`)
- [x] **Assessment 12** — Ledger and payment testing (`docs/assessments/assessment-12.md`)
- [x] **Assessment 13** — Financial API contracts (`docs/assessments/assessment-13.md`)
- [x] **Assessment 14** — Secure deployment and recovery (`docs/assessments/assessment-14.md`)
- [x] **Assessment 15** — Financial incident simulation (`docs/assessments/assessment-15.md`)
