# Assessment 07 — Transfer Consistency Engine & Stateful Agentic Workflow

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-07-transfer-consistency`  
**Service:** `apps/api/src/transfers/`, `apps/api/src/agent/`

---

## 1. Concurrency-Control Strategy & Trade-offs

We use **pessimistic row-level locking in deterministic sorted wallet-ID order** (`SortedRowLockManager`, mirroring PostgreSQL `SELECT ... FOR UPDATE`), paired with an **optimistic `version` counter** incremented on every committed mutation:

| Strategy | Why Chosen / Trade-off |
|---|---|
| **Pessimistic locking (`FOR UPDATE`, sorted IDs)** | Eliminates lost updates and prevents overdrafts under contention with **zero retry storms** on hot wallets. Sorting wallet IDs lexicographically prevents A→B vs B→A deadlocks. Slight latency increase only when two transfers touch the exact same wallet simultaneously. |
| **Optimistic locking (`version` check)** | Tracked as metadata on every wallet for observability/conflict detection; alone it causes high abort/retry rates on hot merchant/treasury wallets. |
| **Idempotency key + payload SHA-256 hash** | Keyed by `(tenantId, idempotencyKey)`. Exact replay returns the original posted transfer (`200`, `reusedIdempotent: true`). Reusing a key with tampered parameters returns `409 IDEMPOTENCY_KEY_CONFLICT`. |
| **Atomic transaction boundary** | Debit entry, credit entry, wallet balance/version updates, idempotency record, and immutable audit log commit or roll back **together**. |

---

## 2. Transfer Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> initiated
    initiated --> pending
    initiated --> failed
    pending --> posted
    pending --> failed
    posted --> reversed
    failed --> [*]
    reversed --> [*]
```

Illegal transitions (e.g., `failed -> posted`, `reversed -> posted`) are rejected by `assertTransferTransition()`.

---

## 3. Stateful Agentic Workflow Graph

```mermaid
flowchart TD
    A[validate_request] -->|valid| B[inspect_balance]
    A -->|invalid args| F[fail]
    B -->|sufficient funds| C[assess_risk]
    B -->|insufficient / missing| F
    C -->|riskScore < 60| E[execute_transfer]
    C -->|riskScore >= 60| H[await_human_approval - CHECKPOINT]
    H -->|approved by ops/admin| E
    H -->|rejected| S[escalate]
    E -->|success idempotent wf:id| D[complete]
    E -->|execution error| S
```

- **Bounded iteration:** `maxSteps` prevents runaway loops and escalates safely (`MAX_STEPS_EXCEEDED`).
- **Checkpointing & resume:** Full typed `WorkflowCheckpoint` persists after every node transition so paused workflows resume from the exact step.
- **Idempotency:** `execute_transfer` passes deterministic key `wf:<workflowId>` so retries never double-debit.
- **Human-in-the-loop:** High-value (`>= $1,000`) or flagged transfers pause (`202 awaiting_approval`); only `ops_analyst`, `finance_admin`, or `platform_admin` can approve/reject.

---

## 4. Verification Commands (PowerShell)

```powershell
Set-Location E:\Assesment\02_Fincore\apps\api

npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Key endpoints:
- `POST /api/v1/consistency/transfers` (supports `Idempotency-Key` header)
- `POST /api/v1/consistency/transfers/:id/reverse` (requires `X-User-Role: ops_analyst` / admin)
- `GET /api/v1/consistency/wallets` (includes `ledgerInvariant`)
- `POST /api/v1/agent/transfer-review/start`
- `POST /api/v1/agent/transfer-review/:workflowId/resume`
- `GET /api/v1/agent/transfer-review/:workflowId`

