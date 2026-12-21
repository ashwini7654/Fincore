# FinCore — Digital Wallet, Ledger & Payment Processing Platform

A simulated digital finance platform built incrementally across the 15 mandatory FinCore assessments (including AI & Agentic Engineering extensions).

> **Simulated Data Only:** No real funds, live payment rails, or real banking credentials are used anywhere in this repository. All balances, accounts, and transactions are synthetic.

## Repository Structure

```text
.
├── apps/
│   ├── web/                 # Next.js (App Router) + TypeScript + Tailwind CSS
│   ├── api/                 # Node.js + Express + TypeScript core API
│   └── analytics/           # Python 3 + FastAPI + Pydantic analytics/AI service
├── docs/
│   ├── assessments/         # Per-assessment implementation docs (assessment-XX.md)
│   ├── architecture/        # Architecture diagrams and design records
│   ├── api/                 # OpenAPI specs and Postman collections
│   └── incidents/           # Incident simulation reports and runbooks
├── infra/
│   ├── docker/              # Dockerfiles and container assets
│   ├── nginx/               # Reverse proxy configs
│   └── scripts/             # Automation, backup, and utility scripts
├── .env.example             # Placeholder environment variables (no secrets)
├── .gitignore
├── docker-compose.yml       # PostgreSQL (pgvector:pg16) + Redis 7
└── README.md
```

## Prerequisites

- **Node.js** 20+ (LTS) and npm
- **Python** 3.11+
- **Docker** & **Docker Compose** v2
- **Git**

## Quick Start (Step 0 Scaffold)

### 1. Configure Environment

```bash
cp .env.example .env
```

*(PowerShell: `Copy-Item .env.example .env`)*

### 2. Start Infrastructure (PostgreSQL with pgvector + Redis)

```bash
docker compose up -d
docker compose ps
```

### 3. Run the Services

#### Frontend (`apps/web` — http://localhost:3000)

```bash
cd apps/web
npm install
npm run dev
```

#### Core API (`apps/api` — http://localhost:4000/health)

```bash
cd apps/api
npm install
npm run dev
```

#### Analytics Service (`apps/analytics` — http://localhost:8000/health)

```bash
cd apps/analytics
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

> **Windows PowerShell tip:** If `npm` fails due to execution policy restrictions, use `npm.cmd` instead of `npm`.

## Health Endpoints

| Service | URL |
|---|---|
| Web UI | `http://localhost:3000` |
| Core API | `http://localhost:4000/health` |
| Analytics Service | `http://localhost:8000/health` |

## Working Conventions

- Work strictly assessment-by-assessment (Assessments 01–15).
- Each assessment delivers core implementation, its matching AI & Agentic Engineering extension (with deterministic mock fallback), automated tests, and documentation in `docs/assessments/assessment-XX.md`.
- Never commit secrets; only update `.env.example` with placeholders.

## Assessment Progress

- [x] **Step 0** — Initial monorepo scaffold
- [x] Assessment 01 — Financial customer frontend (`docs/assessments/assessment-01.md`)
- [x] Assessment 02 — Financial REST APIs (`docs/assessments/assessment-02.md`)
- [x] Assessment 03 — Double-entry ledger database (`docs/assessments/assessment-03.md`)
- [x] Assessment 04 — Financial identity and authorization (`docs/assessments/assessment-04.md`)
- [x] Assessment 05 — Python financial calculations (`docs/assessments/assessment-05.md`)
- [x] Assessment 06 — FastAPI risk analytics (`docs/assessments/assessment-06.md`)
- [x] Assessment 07 — Transfer consistency engine (`docs/assessments/assessment-07.md`)
- [x] Assessment 08 — Payment and notification integrations (`docs/assessments/assessment-08.md`)
- [x] Assessment 09 — Containerized financial stack (`docs/assessments/assessment-09.md`)
- [x] Assessment 10 — Git and change governance (`docs/assessments/assessment-10.md`)
- [x] Assessment 11 — Secure financial CI/CD (`docs/assessments/assessment-11.md`)
- [x] Assessment 12 — Ledger and payment testing (`docs/assessments/assessment-12.md`)
- [x] Assessment 13 — Financial API contracts (`docs/assessments/assessment-13.md`)
- [x] Assessment 14 — Secure deployment and recovery (`docs/assessments/assessment-14.md`)
- [x] Assessment 15 — Financial incident simulation (`docs/assessments/assessment-15.md`)

