# FinCore AI, Agent Workflow & MCP Tool API Contracts

**Version:** `1.0.0`  
**Single Source of Truth:** Aligned with `ai/` (Assessment 10 registry), `docs/api/openapi.yaml`, and `docs/api/mcp-tools.schema.json`.

---

## 1. End-to-End Request Sequence

```mermaid
sequenceDiagram
    participant U as User / UI
    participant API as Express API / Agent
    participant RAG as pgvector Retriever
    participant TOOL as MCP Tool Registry
    participant H as Human Approver

    U->>API: Request + JWT + X-Correlation-Id
    API->>API: Input guardrail (injection + PII redaction)
    API->>RAG: Retrieve tenant & role-filtered chunks
    RAG-->>API: Grounded evidence + source_ref
    API->>TOOL: Invoke allowlisted tool (Zod validated)
    alt Consequential / Write tool
        TOOL-->>API: 202 pending_human_approval
        API->>H: Request approval with exact proposed args
        H-->>API: Approve (MFA + fresh re-auth)
    end
    API-->>U: Structured JSON + citations + usedFallback + disclaimer
```

---

## 2. Prompt & Response Envelopes

- **Versioned Prompts:** Referenced as `<id>@<semver>` (`fincore.transaction-summary@1.0.0`, `fincore.dispute-triage@1.0.0`, `fincore.transfer-explainer@1.0.0`).
- **Response Fields:** `summary`, `keyPoints`, `riskNote`, `recommendedNextAction`, `groundedRecordIds`, `disclaimer`, plus metadata (`provider`, `usedFallback`, `attempts`, `latencyMs`, `tokenUsage`, `correlationId`).
- **Streaming Format (UI Assistant):** Progressive chunk stream supporting `AbortSignal` cancellation (`Stop` control), inline source references, and user feedback/correction persistence.
- **Deterministic Mock Fallback:** When `AI_PROVIDER=mock` or a hosted provider times out/errors (`AI_FALLBACK_TO_MOCK=true`), responses transparently set `usedFallback: true` and never break core financial workflows.

---

## 3. Agent Workflow State-Machine Contract

- **Start:** `POST /api/v1/agent/transfer-review/start`
  - Returns `201 completed` (low-value, low-risk) OR `202 awaiting_approval` (high-value `>= $1,000` / elevated risk) OR `422 failed`.
- **Resume:** `POST /api/v1/agent/transfer-review/{workflowId}/resume`
  - Payload: `{ "decision": "approved" | "rejected", "note": "..." }`
  - Requires `ops_analyst`, `finance_admin`, or `platform_admin`.
  - Uses deterministic idempotency key `wf:<workflowId>` so retries never double-debit.
- **Inspect Checkpoint:** `GET /api/v1/agent/transfer-review/{workflowId}`

---

## 4. MCP Tool Registry Contract

Machine-readable JSON Schemas live in [mcp-tools.schema.json](./mcp-tools.schema.json).

| Tool | Mode | Write/HITL Gate | Allowed Roles |
|---|---|:---:|---|
| `get_wallet_balance` | Read-only | No | All 5 roles |
| `list_recent_transactions` | Read-only | No | All 5 roles |
| `get_payment_status` | Read-only | No | `ops_analyst`, `finance_admin`, `platform_admin` |
| `draft_dispute_note` | Read-only | No | All 5 roles |
| `send_notification_draft` | **Write** | **Yes (`202`)** | `ops_analyst`, `finance_admin`, `platform_admin` |

---

## 5. Data Retention & Known Limitations
- **AI run metadata logs** persist `correlationId`, `promptId`, `outcome`, `latencyMs`, and `tokenUsage` — **never** raw secrets, credentials, or unnecessary PII.
- **Simulated decision support:** Generated narratives and risk scores always set `is_verified_fact: false` / include disclaimers and are **not proof of fraud** or financial advice.

