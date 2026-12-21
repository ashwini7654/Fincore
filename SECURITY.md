# Security Policy

## Synthetic Data Only

FinCore is an educational digital finance assessment repository.
- **Never** use real bank accounts, live payment credentials, customer PII, or real funds.
- **Never** commit `.env` files, API keys, private keys, or bearer tokens.

## Reporting a Vulnerability

If you discover a security issue in this repository:
1. Do **not** open a public issue containing exploit details or secrets.
2. Report it privately to the repository maintainer via GitHub Private Vulnerability Reporting or direct contact.
3. Include affected path, reproduction steps using synthetic data, and suggested remediation.

## Secret Handling & Remediation

If a secret is accidentally committed:
1. **Revoke and rotate** the credential immediately.
2. Remove it from the branch and rewrite Git history if needed.
3. Record the incident in `docs/incidents/` without pasting the leaked value.

## Baseline Security Controls

- Server-side input validation and safe error responses (no stack traces).
- Least-privilege RBAC and tenant isolation enforced across APIs, RAG retrieval, and AI tools.
- Explicit allowlists and human-in-the-loop approvals for consequential AI actions.
- Non-root, read-only-capable container execution with runtime env-injected secrets.

