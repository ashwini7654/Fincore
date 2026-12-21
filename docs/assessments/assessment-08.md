# Assessment 08 — Payment & Notification Integrations + MCP Tool Calling

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-08-integrations-mcp`  
**Service:** `apps/api/src/integrations/`, `apps/api/src/mcp/`

> **Sandbox / Mock Only:** No real payment rails, live webhook secrets, or real email/SMS providers are used.

---

## 1. Integrations Architecture (`apps/api/src/integrations/`)

- **Payment Provider Adapter** ([payment-provider.ts](../../apps/api/src/integrations/payment-provider.ts)) — `PaymentProviderAdapter` interface + `MockPaymentProviderAdapter` supporting intent creation, capture, partial/full refund ceiling checks, and status lookup.
- **Webhook Verification & Deduplication** ([webhooks.ts](../../apps/api/src/integrations/webhooks.ts)):
  - Verifies **HMAC-SHA256** signature over `${timestamp}.${rawBody}` using `crypto.timingSafeEqual`.
  - Rejects timestamps outside the **300-second replay window**.
  - Deduplicates repeated `eventId` deliveries idempotently (`outcome: "duplicate_ignored"`).
  - Raw body is captured cleanly via `express.json({ verify })`.
- **Notification Delivery Adapter** ([notifications.ts](../../apps/api/src/integrations/notifications.ts)) — Mock `email`, `sms`, and `in_app` adapter with delivery status tracking and automatic **recipient PII masking** in logs.
- **Resilience Controls** ([resilience.ts](../../apps/api/src/integrations/resilience.ts)) — Per-call timeout (`withTimeout`), bounded exponential backoff retries (`retryWithBackoff`), and `CircuitBreaker` (fails fast with `503 CIRCUIT_OPEN` after consecutive failures).

---

## 2. MCP-Style Allowlisted Tool Registry (`apps/api/src/mcp/`)

| Tool | Type | Allowed Roles | Confirmation Required |
|---|---|---|:---:|
| `get_wallet_balance` | Read-only | All 5 roles | No |
| `list_recent_transactions` | Read-only | All 5 roles | No |
| `get_payment_status` | Read-only | `ops_analyst`, `finance_admin`, `platform_admin` | No |
| `draft_dispute_note` | Read-only | All 5 roles | No |
| `send_notification_draft` | **Write** | `ops_analyst`, `finance_admin`, `platform_admin` | **Yes (`202`)** |

Every invocation enforces:
- Static allowlist (blocks arbitrary URL/SQL/shell calls with `403 TOOL_NOT_ALLOWLISTED`)
- Caller RBAC & tenant scoping
- Strict **Zod input AND output validation**
- Safe invocation audit log (`toolName`, `outcome`, `latencyMs`, `correlationId`, zero secrets)

---

## 3. Verification Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore\apps\api

npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Key endpoints:
- `POST /api/v1/integrations/payments/intents`, `/:id/capture`, `/:id/refund`, `GET /:id`
- `POST /api/v1/integrations/webhooks/payment`, `GET /api/v1/integrations/events`
- `POST /api/v1/integrations/notifications`, `GET /api/v1/integrations/notifications`
- `GET /api/v1/mcp/tools`, `POST /api/v1/mcp/call`, `GET /api/v1/mcp/logs`

