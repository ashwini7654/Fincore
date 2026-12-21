## Summary

<!-- Briefly describe the change and which Assessment / Issue it addresses. -->

- Assessment / Scope: `Assessment XX`
- Branch pattern: `feat/*` / `fix/*` / `hotfix/*` / `chore/*`

## Checklist

- [ ] Code is scoped strictly to this assessment/task (no unrelated changes).
- [ ] Automated tests added/updated (success, invalid input, boundary/auth, failure path) and passing locally.
- [ ] Monetary values use `Decimal` / `NUMERIC(19,4)` / integer minor units (no binary `float` for money).
- [ ] No real secrets, API keys, banking credentials, or real PII committed (`.env.example` updated with placeholders only).
- [ ] Untrusted inputs validated server-side; errors are safe (no stack traces/secrets leaked).
- [ ] If AI prompts, schemas, or agent definitions changed: bumped version, added before/after eval note, and ran `python ai/validate_registry.py`.
- [ ] Documentation updated (`docs/assessments/assessment-XX.md`, `CHANGELOG.md`, `README.md` as applicable).

