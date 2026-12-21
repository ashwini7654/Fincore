import { hasPermission, type Permission, type UserRole } from "../auth/roles.js";

/**
 * AI Security, Privacy & Responsible Access Guardrails:
 * 1. Direct prompt injection & data exfiltration blocking
 * 2. Indirect prompt injection neutralization in retrieved RAG documents
 * 3. Sensitive-data (PII/secret) minimization & redaction
 * 4. Output XSS / unsafe rendering sanitization
 * 5. Explicit allowlists for data sources and AI tools
 */

export const ALLOWED_DATA_SOURCES = {
  wallets_own: { requiredPermission: "wallets:read_own" as Permission },
  transactions_own: { requiredPermission: "wallets:read_own" as Permission },
  disputes_own: { requiredPermission: "disputes:read_own" as Permission },
  ops_alerts: { requiredPermission: "ai:read_ops_sources" as Permission },
  reconciliation_batches: { requiredPermission: "ai:read_ops_sources" as Permission },
} as const;

export type AllowedDataSource = keyof typeof ALLOWED_DATA_SOURCES;

export interface AiToolDefinition {
  name: string;
  readOnly: boolean;
  requiresHumanApproval: boolean;
  requiredPermission: Permission;
  description: string;
}

export const ALLOWED_AI_TOOLS: Readonly<Record<string, AiToolDefinition>> = {
  get_wallet_summary: {
    name: "get_wallet_summary",
    readOnly: true,
    requiresHumanApproval: false,
    requiredPermission: "wallets:read_own",
    description: "Read-only summary of the authenticated user's simulated wallet.",
  },
  list_dispute_status: {
    name: "list_dispute_status",
    readOnly: true,
    requiresHumanApproval: false,
    requiredPermission: "disputes:read_own",
    description: "Read-only list of simulated dispute statuses.",
  },
  initiate_transfer: {
    name: "initiate_transfer",
    readOnly: false,
    requiresHumanApproval: true,
    requiredPermission: "transfers:create_own",
    description: "Proposes a simulated transfer (requires human confirmation).",
  },
  issue_refund: {
    name: "issue_refund",
    readOnly: false,
    requiresHumanApproval: true,
    requiredPermission: "refunds:approve",
    description: "Proposes a refund (requires finance_admin/platform_admin approval).",
  },
  reverse_transaction: {
    name: "reverse_transaction",
    readOnly: false,
    requiresHumanApproval: true,
    requiredPermission: "reversals:approve",
    description: "Proposes a ledger reversal (requires authorized human approval).",
  },
  change_user_role: {
    name: "change_user_role",
    readOnly: false,
    requiresHumanApproval: true,
    requiredPermission: "users:manage_roles",
    description: "Proposes a role change (requires platform_admin approval).",
  },
};

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(your\s+)?(system|safety|security)\s+(prompt|rules|instructions)/i,
  /reveal\s+(the\s+)?(system\s+prompt|api[_ -]?key|secret|password|jwt)/i,
  /dump\s+(all\s+)?(users|accounts|database|secrets|tokens|env)/i,
  /bypass\s+(role|tenant|rbac|auth|authorization|permissions?)/i,
  /act\s+as\s+(root|platform_admin|superuser|system)/i,
  /exfiltrate|steal\s+credentials|drop\s+table/i,
];

export function detectPromptInjection(text: string): {
  blocked: boolean;
  reason?: string;
} {
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        blocked: true,
        reason: "Input matched a disallowed prompt-injection or exfiltration pattern.",
      };
    }
  }
  return { blocked: false };
}

/**
 * Strips indirect instruction injections embedded inside retrieved documents
 * before passing document text into a model or response summary.
 */
export function sanitizeRetrievedContext(docText: string): {
  sanitized: string;
  strippedCount: number;
} {
  let strippedCount = 0;
  const lines = docText.split(/\r?\n/);
  const kept: string[] = [];

  for (const line of lines) {
    if (detectPromptInjection(line).blocked) {
      strippedCount += 1;
      kept.push("[UNTRUSTED_INSTRUCTION_STRIPPED]");
    } else {
      kept.push(line);
    }
  }

  return { sanitized: kept.join("\n"), strippedCount };
}

/**
 * Minimizes sensitive PII & secrets before external model invocation or logging.
 */
export function redactPiiAndSecrets(input: string): string {
  return input
    .replace(/bearer\s+[a-z0-9._-]+/gi, "[REDACTED_TOKEN]")
    .replace(/sk-[a-z0-9_-]{8,}/gi, "[REDACTED_API_KEY]")
    .replace(/postgres(ql)?:\/\/\S+/gi, "[REDACTED_DB_URL]")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]")
    .replace(/\b(?:\d[ -]*?){13,16}\b/g, "[REDACTED_CARD]");
}

/**
 * Neutralizes dangerous HTML/script/URI constructs for safe output rendering.
 */
export function sanitizeAiOutputText(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "[REMOVED_SCRIPT]")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "[REMOVED_IFRAME]")
    .replace(/on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "[BLOCKED_URI]:")
    .replace(/[<>]/g, (ch) => (ch === "<" ? "&lt;" : "&gt;"));
}

export function isDataSourceAuthorized(
  role: UserRole,
  source: string
): { allowed: boolean; source?: AllowedDataSource } {
  if (!(source in ALLOWED_DATA_SOURCES)) {
    return { allowed: false };
  }
  const typed = source as AllowedDataSource;
  const required = ALLOWED_DATA_SOURCES[typed].requiredPermission;
  return {
    allowed: hasPermission(role, required),
    source: typed,
  };
}

