/**
 * Server-side RBAC definitions for all 5 FinCore roles.
 * Authorization is ALWAYS enforced server-side on APIs, RAG retrieval, and AI tools.
 */

export type UserRole =
  | "customer"
  | "support_agent"
  | "ops_analyst"
  | "finance_admin"
  | "platform_admin";

export const ALL_ROLES: readonly UserRole[] = [
  "customer",
  "support_agent",
  "ops_analyst",
  "finance_admin",
  "platform_admin",
] as const;

export type Permission =
  | "wallets:read_own"
  | "wallets:read_tenant"
  | "wallets:freeze"
  | "transfers:create_own"
  | "disputes:read_own"
  | "disputes:read_tenant"
  | "disputes:triage"
  | "refunds:approve"
  | "reversals:approve"
  | "risk_alerts:read"
  | "reconciliation:read"
  | "audit:read"
  | "users:manage_roles"
  | "ai:assist"
  | "ai:read_ops_sources";

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  customer: new Set<Permission>([
    "wallets:read_own",
    "transfers:create_own",
    "disputes:read_own",
    "ai:assist",
  ]),
  support_agent: new Set<Permission>([
    "wallets:read_own",
    "wallets:read_tenant",
    "disputes:read_own",
    "disputes:read_tenant",
    "ai:assist",
  ]),
  ops_analyst: new Set<Permission>([
    "wallets:read_own",
    "wallets:read_tenant",
    "wallets:freeze",
    "disputes:read_own",
    "disputes:read_tenant",
    "disputes:triage",
    "risk_alerts:read",
    "reconciliation:read",
    "audit:read",
    "ai:assist",
    "ai:read_ops_sources",
  ]),
  finance_admin: new Set<Permission>([
    "wallets:read_own",
    "wallets:read_tenant",
    "wallets:freeze",
    "transfers:create_own",
    "disputes:read_own",
    "disputes:read_tenant",
    "disputes:triage",
    "refunds:approve",
    "reversals:approve",
    "risk_alerts:read",
    "reconciliation:read",
    "audit:read",
    "ai:assist",
    "ai:read_ops_sources",
  ]),
  platform_admin: new Set<Permission>([
    "wallets:read_own",
    "wallets:read_tenant",
    "wallets:freeze",
    "transfers:create_own",
    "disputes:read_own",
    "disputes:read_tenant",
    "disputes:triage",
    "refunds:approve",
    "reversals:approve",
    "risk_alerts:read",
    "reconciliation:read",
    "audit:read",
    "users:manage_roles",
    "ai:assist",
    "ai:read_ops_sources",
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export interface AuthActor {
  userId: string;
  tenantId: string;
  role: UserRole;
  sessionId: string;
  mfaVerified: boolean;
  reauthAt: number; // unix seconds
}

export function canAccessTenantResource(
  actor: AuthActor,
  resource: { tenantId: string; ownerId: string },
  options?: { allowSupportRead?: boolean }
): boolean {
  if (actor.tenantId !== resource.tenantId) {
    return false;
  }
  if (actor.userId === resource.ownerId) {
    return true;
  }
  if (options?.allowSupportRead && hasPermission(actor.role, "wallets:read_tenant")) {
    return true;
  }
  return false;
}

