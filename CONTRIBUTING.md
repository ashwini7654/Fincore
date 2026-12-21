# Contributing to FinCore

Thank you for following the FinCore change governance workflow.

> **Synthetic Data Only:** Never commit real funds data, live banking credentials, API keys, or `.env` files.

## Branching Strategy

- `main`: Protected release branch (tagged releases only; PRs from `dev` or `hotfix/*`).
- `dev`: Integration branch (all assessment/feature PRs merge here).
- `feat/<scope>`: Feature and assessment branches created from `dev` (e.g., `feat/assessment-10-git-governance`).
- `fix/<scope>`: Non-urgent bug fixes from `dev`.
- `hotfix/<scope>`: Urgent production fixes branched from `main`, merged to both `main` and `dev`.

## Conventional Commits

Format: `<type>(<scope>): <imperative summary>`

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, `sec`.

Examples:
- `feat(web): add customer dispute filing form`
- `fix(api): reject tampered idempotency key payload`
- `docs(governance): document prompt versioning lifecycle`

## Pull Request Rules

1. One logical change / assessment per PR.
2. Complete the checklist in `.github/PULL_REQUEST_TEMPLATE.md`.
3. Passing automated checks (tests, typecheck, secret scan, AI registry validation) are required before merging.
4. Migrations, auth/RBAC, transfer concurrency, and AI prompt changes require explicit review (`CODEOWNERS`).
5. Squash or merge cleanly; delete merged feature branches after merge.

## AI Prompt & Agent Changes

All prompt templates and agent definitions live under `ai/`. When changing behavior:
- Bump semantic `version` (never mutate a released prompt version in place).
- Update `changelog` inside the manifest and note before/after behavior in your PR.
- Run `python ai/validate_registry.py` and `python -m unittest discover -s ai/tests -v`.

