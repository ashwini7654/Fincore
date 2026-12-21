# Assessment 10 — Git & Change Governance + Versioned AI Registry

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-10-git-governance`

---

## 1. Git Workflow & Branch Governance

```mermaid
flowchart LR
    F["feat/* | fix/*"] -->|PR + checks + review| D[dev]
    D -->|Release PR + tag| M[main]
    M --> H[hotfix/*]
    H -->|Emergency PR| M
    H -->|Back-merge PR| D
```

Governance files added:
- **[CONTRIBUTING.md](../../CONTRIBUTING.md)** — Branching strategy, Conventional Commits, PR review checklist, AI prompt change policy
- **[CHANGELOG.md](../../CHANGELOG.md)** — Semantic release log covering Step 0 through Assessment 10
- **[SECURITY.md](../../SECURITY.md)** — Vulnerability reporting, secret remediation, synthetic-data-only policy
- **[.github/PULL_REQUEST_TEMPLATE.md](../../.github/PULL_REQUEST_TEMPLATE.md)** — Verification, `Decimal`, secret, AI versioning, and docs checklist
- **[.github/ISSUE_TEMPLATE/](../../.github/ISSUE_TEMPLATE/)** — `bug_report.md`, `feature_request.md`, `security_incident.md`
- **[.github/CODEOWNERS](../../.github/CODEOWNERS)** — Review ownership for `apps/*`, DB migrations, auth, transfers, infra, and `ai/`
- **[.github/workflows/governance.yml](../../.github/workflows/governance.yml)** — Automated PR branch naming check, secret-pattern scan, and AI registry validation + tests

---

## 2. Versioned AI Prompt & Agent Registry (`ai/`)

All prompts, output schemas, evaluation fixtures, and agent definitions are version-controlled as reviewed software artifacts:
- **`ai/prompts/`** — `transaction-summary.v1.json`, `dispute-triage.v1.json`, `transfer-explainer.v1.json`
- **`ai/agents/`** — `transfer-review-agent.v1.json`, `dispute-triage-agent.v1.json` (explicit `allowed_tools`, `max_iterations`, `human_approval_gates`, `fallback_policy`)
- **`ai/schemas/output-v1.schema.json`** — Shared JSON Schema contract
- **`ai/evals/prompt-eval-sample.v1.json`** — Representative before/after examples

### Prompt Lifecycle & Rollback Plan
1. Draft new version as a **new file** (e.g., `transaction-summary.v2.json` with `"version": "2.0.0"` — never overwrite an active released version).
2. Add before/after evaluation cases in `ai/evals/`.
3. Open a PR; `governance.yml` runs `validate_registry.py` and unit tests.
4. **Rollback:** Flip the configured prompt reference back to `@1.0.0` (immutable previous version remains on disk and in Git history) and tag a patch release.

---

## 3. Local Verification Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore

# Validate AI prompt/agent registry AND scan repo for secret patterns
python ai/validate_registry.py --scan-repo

# Run automated registry validation unit tests
python -m unittest discover -s ai/tests -v
```

