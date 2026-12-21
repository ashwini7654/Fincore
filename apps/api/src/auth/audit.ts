import { randomUUID } from "node:crypto";

/**
 * Append-only immutable audit log for authentication, authorization,
 * sensitive-action confirmations, and AI security/approval events.
 * Exposes NO update or delete methods; stored entries are Object.freeze'd.
 */

export type AuditAction =
  | "USER_REGISTERED"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "MFA_CHALLENGE_ISSUED"
  | "MFA_VERIFIED"
  | "MFA_FAILED"
  | "TOKEN_REFRESHED"
  | "TOKEN_REUSE_DETECTED"
  | "SESSION_REVOKED"
  | "REAUTH_SUCCESS"
  | "REAUTH_FAILED"
  | "ROLE_CHANGED"
  | "TX_CONFIRMED"
  | "AUTHZ_DENIED"
  | "AI_PROMPT_BLOCKED"
  | "AI_TOOL_DENIED"
  | "AI_ACTION_PROPOSED"
  | "AI_ACTION_APPROVED"
  | "AI_ACTION_REJECTED";

export interface AuditRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly actorId: string;
  readonly actorRole: string;
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId: string;
  readonly correlationId: string;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "refreshtoken",
  "accesstoken",
  "secret",
  "apikey",
  "code",
  "mfacode",
]);

function sanitizeMetadata(
  meta: Record<string, unknown>
): Readonly<Record<string, unknown>> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    clean[key] = REDACTED_KEYS.has(key.toLowerCase()) ? "[REDACTED]" : value;
  }
  return Object.freeze(clean);
}

export class ImmutableAuditLog {
  private readonly entries: AuditRecord[] = [];

  append(input: {
    tenantId: string;
    actorId: string;
    actorRole: string;
    action: AuditAction;
    targetType: string;
    targetId: string;
    correlationId: string;
    metadata?: Record<string, unknown>;
  }): AuditRecord {
    const record: AuditRecord = Object.freeze({
      id: `aud_${randomUUID().slice(0, 12)}`,
      tenantId: input.tenantId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      correlationId: input.correlationId,
      metadata: sanitizeMetadata(input.metadata ?? {}),
      createdAt: new Date().toISOString(),
    });
    this.entries.unshift(record);
    return record;
  }

  list(filter?: { tenantId?: string; action?: AuditAction }): readonly AuditRecord[] {
    const filtered = this.entries.filter((entry) => {
      if (filter?.tenantId && entry.tenantId !== filter.tenantId) return false;
      if (filter?.action && entry.action !== filter.action) return false;
      return true;
    });
    return Object.freeze(filtered);
  }
}

