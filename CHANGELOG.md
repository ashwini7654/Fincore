# Changelog

All notable changes to FinCore are documented in this file following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [0.10.0] — Assessment 10: Git & Change Governance + AI Registry
### Added
- Repository governance: PR template, issue templates (`bug_report`, `feature_request`, `security_incident`), `CODEOWNERS`, `CONTRIBUTING.md`, `SECURITY.md`, and `CHANGELOG.md`.
- GitHub Actions workflow `.github/workflows/governance.yml` (branch naming check, secret-pattern scan, AI registry validation + unit tests).
- Centralized versioned AI prompt and agent registry under `ai/` with automated validator (`ai/validate_registry.py`) and `unittest` suite.

## [0.9.0] — Assessment 09: Containerized Financial Stack
### Added
- Multi-stage non-root Dockerfiles and `.dockerignore` files for `web`, `api`, and `analytics`.
- Hardened `docker-compose.yml` with isolated `fincore_internal` network, healthchecks, resource limits, optional `local-llm` profile, and smoke-test scripts.

## [0.8.0] — Assessment 08: Payment & Notification Integrations + MCP
### Added
- Sandbox payment provider adapter, HMAC-SHA256 webhook verification with replay protection and deduplication, notification masking adapter, timeout/retry/circuit breaker utilities, and allowlisted MCP-style tool registry.

## [0.7.0] — Assessment 07: Transfer Consistency Engine + Agent Workflow
### Added
- Atomic double-entry transfer consistency engine with deadlock-free sorted row locks, idempotency payload hashing, state-machine enforcement, and bounded stateful agentic review workflow with checkpoints and human approval gates.

## [0.6.0] — Assessment 06: FastAPI Risk Analytics & AI Service
### Added
- Velocity, pattern detection, and operations risk reporting endpoints (decision-support disclaimer) plus grounded Q&A/anomaly explanation service with bounded concurrency, retries, fallback, rate limiting, `/ready`, and `/metrics`.

## [0.5.0] — Assessment 05: Python Financial Calculations & Knowledge Pipeline
### Added
- Exact `Decimal` fee, interest, statement summary, and reconciliation modules with explicit rounding rules, benchmark script, versioned synthetic dataset, and resumable knowledge pipeline.

## [0.4.0] — Assessment 04: Financial Identity, Authorization & AI Security
### Added
- `scrypt` password hashing, HS256 JWT sessions with refresh rotation & reuse detection, MFA simulation, 5-role RBAC, re-auth gates, immutable audit trail, prompt-injection/XSS/PII guardrails, and human approval queue.

## [0.3.0] — Assessment 03: Double-Entry Ledger Database & `pgvector`
### Added
- PostgreSQL schema migrations (`NUMERIC(19,4)`, immutability triggers, deferred double-entry balance trigger), `pgvector` tenant/role-scoped document chunks, deterministic mock embeddings, idempotent seed, and RAG retrieval tests.

## [0.2.0] — Assessment 02: Financial REST APIs & LLM Orchestration
### Added
- Versioned Express REST APIs (`/api/v1`) across 9 financial modules with Zod validation, correlation IDs, pagination, safe error handling, and LLM orchestration service with versioned prompts and mock fallback.

## [0.1.0] — Assessment 01: Financial Customer Frontend
### Added
- Responsive Next.js Customer and Operations dashboards with `Simulated Balance` labels, Zod client validation, accessible components, streaming mock FinCore Assistant with citations/feedback/fallback, and Vitest/RTL tests.

## [0.0.1] — Step 0: Initial Monorepo Scaffold
### Added
- Root `.gitignore`, `.env.example`, `docker-compose.yml` (`pgvector:pg16` + `redis:7`), `README.md`, and runnable scaffolds for `apps/web`, `apps/api`, and `apps/analytics`.

