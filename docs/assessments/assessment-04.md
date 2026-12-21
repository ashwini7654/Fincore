# Assessment 04 — Financial Identity, Authorization & AI Security

**Status:** Implemented & Verified  
**Branch:** `feat/assessment-04-identity-auth`  
**Service:** `apps/api/src/auth/`, `apps/api/src/ai-security/`

> **Simulated Credentials Only:** All seeded users, passwords, and MFA codes are strictly synthetic for local assessment demos and automated tests. Passwords are always hashed with `scrypt` + unique per-user random salt and compared in constant time.

---

## 1. Threat Model (Core APIs & AI Features)

| Threat | Mitigation Implemented |
|---|---|
| Credential theft / plaintext storage | `scrypt` hashing (`scrypt$<salt>$<hash>`) + `timingSafeEqual`; refresh tokens & MFA codes stored strictly as SHA-256 hashes |
| JWT algorithm confusion / forgery | HS256-only verifier (`alg === "HS256"`, `typ === "JWT"`, `iss === "fincore-api"`), strict `exp` enforcement, constant-time HMAC compare |
| Refresh token theft & replay | Refresh token rotation on every `/auth/refresh`; **replaying a rotated token immediately revokes the entire session family** (`TOKEN_REUSE_DETECTED`) |
| Brute-force login / AI abuse | Sliding-window rate limiter (`429 RATE_LIMITED` + `Retry-After`) on auth & AI endpoints |
| Privilege escalation / IDOR | Server-side RBAC matrix across all 5 roles + `canAccessTenantResource()` enforcing both `tenantId` and `ownerId` |
| High-risk action hijacking | Explicit confirmation (`confirmed: true`) + fresh password re-authentication (`reauthAt <= 300s`) for high-value transfers (`>= $1,000`) and role changes |
| Direct prompt injection & exfiltration | Input guardrail blocks instruction overrides, secret/system-prompt extraction, and role-bypass prompts (`AI_PROMPT_BLOCKED`) |
| Indirect prompt injection (RAG) | `sanitizeRetrievedContext()` strips disallowed instruction lines from retrieved document chunks |
| PII / secret leakage | `redactPiiAndSecrets()` scrubs emails, SSNs, card-like digits, Bearer tokens, API keys, and DB URLs before model/output/logs |
| Insecure AI output rendering (XSS) | `sanitizeAiOutputText()` neutralizes `<script>`, `<iframe>`, `on*=`, `javascript:` URIs, and escapes `<`/`>` |
| Unauthorized tool / source execution | Explicit `ALLOWED_DATA_SOURCES` & `ALLOWED_AI_TOOLS` allowlists checked against the caller's role & tenant |
| Autonomous irreversible agent actions | Consequential tools (`initiate_transfer`, `issue_refund`, `reverse_transaction`, `change_user_role`) return `202 pending_human_approval` until an authorized human approves with MFA + recent re-auth |

---

## 2. Five-Role RBAC Matrix

| Capability | `customer` | `support_agent` | `ops_analyst` | `finance_admin` | `platform_admin` |
|---|:---:|:---:|:---:|:---:|:---:|
| Read own wallets / disputes | Yes | Yes | Yes | Yes | Yes |
| Create own transfers | Yes | — | — | Yes | Yes |
| Read tenant wallets / disputes | — | Yes | Yes | Yes | Yes |
| Triage disputes / freeze wallets | — | — | Yes | Yes | Yes |
| Read risk alerts & reconciliation | — | — | Yes | Yes | Yes |
| Read immutable audit logs | — | — | Yes | Yes | Yes |
| Approve refunds / reversals | — | — | — | Yes | Yes |
| Manage user roles | — | — | — | — | Yes |
| Use AI read-only tools | Yes | Yes | Yes | Yes | Yes |
| Query ops AI data sources | — | — | Yes | Yes | Yes |

*(Cross-tenant access is denied for ALL roles, including `platform_admin`.)*

---

## 3. Endpoints Added (`/api/v1`)

### Authentication, Sessions & RBAC
- `POST /api/v1/auth/register` — Creates a `customer` account with `scrypt` hashed password
- `POST /api/v1/auth/login` — Verifies password and issues single-use 6-digit MFA challenge (`simulatedMfaCode` omitted when `NODE_ENV=production`)
- `POST /api/v1/auth/mfa/verify` — Verifies MFA code (5-attempt cap, 5-min TTL) and returns HS256 access token + refresh token
- `POST /api/v1/auth/refresh` — Rotates refresh token; replay revokes entire session
- `POST /api/v1/auth/logout` — Revokes active session
- `POST /api/v1/auth/reauth` — Re-verifies password to refresh `reauthAt`
- `GET /api/v1/auth/me` — Returns safe user profile (never returns `passwordHash`)
- `GET /api/v1/resources/:ownerId/wallet` — Enforces tenant + resource ownership
- `POST /api/v1/transactions/confirm` — Explicit confirmation; requires recent re-auth for `>= $1,000`
- `PATCH /api/v1/admin/users/:userId/role` — Requires `platform_admin` + MFA + recent re-auth
- `GET /api/v1/audit-logs` — Tenant-scoped immutable audit log (`Object.freeze` append-only)

### AI Security & Human-in-the-Loop Approvals
- `POST /api/v1/ai/secure-assist` — Rate-limited; runs prompt injection detection, data source allowlist/RBAC check, PII/secret redaction, indirect-injection snippet sanitization, and XSS output sanitization
- `POST /api/v1/ai/tools/execute` — Enforces tool allowlist & RBAC; routes consequential tools to approval queue (`202`)
- `GET /api/v1/ai/approvals` — Lists tenant-scoped AI action proposals
- `POST /api/v1/ai/approvals/:id/decision` — Human approve/reject (MFA + recent re-auth + tool permission + tenant match) with immutable audit entry recording approver and agent proposal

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

Synthetic test accounts (local/test only, password `FinCore!Demo2026` unless `DEMO_SEED_PASSWORD` is set):
- `customer@alpha.fincore.example` (`customer`, `tenant_alpha`)
- `customer@beta.fincore.example` (`customer`, `tenant_beta`)
- `support@alpha.fincore.example` (`support_agent`, `tenant_alpha`)
- `ops@alpha.fincore.example` (`ops_analyst`, `tenant_alpha`)
- `finance@alpha.fincore.example` (`finance_admin`, `tenant_alpha`)
- `admin@alpha.fincore.example` (`platform_admin`, `tenant_alpha`)

*(Note: Zero external JWT/bcrypt dependencies were required — Node.js built-in `crypto` provides `scrypt`, `timingSafeEqual`, `createHmac`, and `randomInt` cleanly.)*

