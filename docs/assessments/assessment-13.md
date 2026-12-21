# Assessment 13 — Financial API Contracts & AI/Agent/Tool Documentation

**Status:** Implemented & Validated  
**Branch:** `feat/assessment-13-api-contracts`

---

## 1. Documentation Index (`docs/api/`)

| Artifact | Format | Purpose |
|---|---|---|
| **[openapi.yaml](../api/openapi.yaml)** | OpenAPI 3.1.0 | Complete Core API contract (auth/MFA, wallets, transfers, payments, refunds, reversals, disputes, statements, HMAC webhooks, AI, agent workflow, MCP tools) |
| **[analytics-openapi.json](../api/analytics-openapi.json)** | OpenAPI 3.1 JSON | Exported live schema from FastAPI (`apps/analytics`) |
| **[mcp-tools.schema.json](../api/mcp-tools.schema.json)** | JSON Schema | Machine-readable MCP tool definitions, roles, HITL flags, input/output schemas & error codes |
| **[ai-agent-contracts.md](../api/ai-agent-contracts.md)** | Markdown + Mermaid | Sequence diagram, prompt/response envelopes, streaming, fallback, agent state-machine & retention policy |
| **[fincore.postman_collection.json](../api/fincore.postman_collection.json)** | Postman v2.1 | Importable synthetic request collection (zero secrets) |

---

## 2. Versioning & Deprecation Policy
- URL-path versioning (`/api/v1/...`).
- Additive fields are backward-compatible; removing/renaming fields or changing monetary types requires `/api/v2/...`.
- Deprecated endpoints advertise a sunset period (`Deprecation` header + `CHANGELOG.md` notice) before removal.

## 3. Standardized Error Taxonomy
All errors use `{ error: { code, message, details?, correlationId } }`:
- `400 VALIDATION_ERROR` / `INVALID_JSON`
- `401 UNAUTHORIZED` / `INVALID_WEBHOOK_SIGNATURE` / `SESSION_REVOKED`
- `403 FORBIDDEN` / `REAUTH_REQUIRED` / `TOOL_NOT_ALLOWLISTED`
- `404 NOT_FOUND`
- `409 CONFLICT` / `IDEMPOTENCY_KEY_CONFLICT` / `ALREADY_REVERSED`
- `422 INSUFFICIENT_FUNDS` / `CURRENCY_MISMATCH` / `REFUND_EXCEEDS_AMOUNT`
- `429 RATE_LIMITED`
- `500 INTERNAL_SERVER_ERROR` (safe generic message — zero stack traces)

---

## 4. Exact Verification Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore

# Validate OpenAPI 3.1, MCP JSON schemas, and Postman collection
apps\analytics\.venv\Scripts\python.exe scripts/validate_openapi.py

# Run contract validation unit tests
apps\analytics\.venv\Scripts\python.exe -m unittest discover -s scripts/tests -v

# Re-export FastAPI live OpenAPI schema
Set-Location apps\analytics
.\.venv\Scripts\python.exe -c "import json; from app.main import app; open('../../docs/api/analytics-openapi.json','w').write(json.dumps(app.openapi(), indent=2))"
```

