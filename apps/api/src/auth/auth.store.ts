import { randomUUID } from "node:crypto";
import {
  generateMfaCode,
  generateOpaqueToken,
  hashPassword,
  safeCompareHex,
  sha256Hex,
  verifyPassword,
} from "./crypto.js";
import type { UserRole } from "./roles.js";

export interface StoredUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

export interface SafeUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: UserRole;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tenantId: string;
  currentRefreshHash: string;
  previousRefreshHashes: Set<string>;
  mfaVerified: boolean;
  reauthAt: number;
  revoked: boolean;
  revokedReason?: string;
  createdAt: string;
  expiresAt: number;
}

export interface MfaChallenge {
  id: string;
  userId: string;
  tenantId: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  used: boolean;
  expiresAt: number;
}

export function toSafeUser(user: StoredUser): SafeUser {
  return {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    createdAt: user.createdAt,
  };
}

/**
 * AuthStore manages users (hashed passwords only), MFA challenges (hashed single-use codes),
 * and sessions with refresh token rotation & reuse detection.
 * Synthetic demo passwords are only set via seed helper with scrypt hashing.
 */
export class AuthStore {
  private users = new Map<string, StoredUser>();
  private usersByEmail = new Map<string, string>();
  private sessions = new Map<string, SessionRecord>();
  private mfaChallenges = new Map<string, MfaChallenge>();

  constructor(seedSyntheticUsers = true) {
    if (seedSyntheticUsers) {
      this.seedDefaultUsers();
    }
  }

  private seedDefaultUsers(): void {
    // Synthetic password exclusively for local assessment demos/tests (NEVER real creds)
    const demoPass = process.env.DEMO_SEED_PASSWORD || "FinCore!Demo2026";
    const seeds: Array<{
      id: string;
      tenantId: string;
      email: string;
      fullName: string;
      role: UserRole;
    }> = [
      { id: "usr_cust_a", tenantId: "tenant_alpha", email: "customer@alpha.fincore.example", fullName: "Aarav Mehta (Synthetic)", role: "customer" },
      { id: "usr_cust_b", tenantId: "tenant_beta", email: "customer@beta.fincore.example", fullName: "Liam Brooks (Synthetic)", role: "customer" },
      { id: "usr_support_a", tenantId: "tenant_alpha", email: "support@alpha.fincore.example", fullName: "Sara Kim (Synthetic)", role: "support_agent" },
      { id: "usr_ops_a", tenantId: "tenant_alpha", email: "ops@alpha.fincore.example", fullName: "Devon Patel (Synthetic)", role: "ops_analyst" },
      { id: "usr_fin_a", tenantId: "tenant_alpha", email: "finance@alpha.fincore.example", fullName: "Elena Ross (Synthetic)", role: "finance_admin" },
      { id: "usr_admin_a", tenantId: "tenant_alpha", email: "admin@alpha.fincore.example", fullName: "Vikram Rao (Synthetic)", role: "platform_admin" },
    ];

    for (const s of seeds) {
      const user: StoredUser = {
        ...s,
        passwordHash: hashPassword(demoPass),
        createdAt: "2026-12-01T00:00:00.000Z",
      };
      this.users.set(user.id, user);
      this.usersByEmail.set(user.email.toLowerCase(), user.id);
    }
  }

  registerUser(input: {
    email: string;
    fullName: string;
    password: string;
    tenantId?: string;
  }): StoredUser {
    const normalized = input.email.toLowerCase();
    if (this.usersByEmail.has(normalized)) {
      throw new Error("EMAIL_EXISTS");
    }
    const user: StoredUser = {
      id: `usr_${randomUUID().slice(0, 10)}`,
      tenantId: input.tenantId ?? "tenant_alpha",
      email: normalized,
      fullName: input.fullName,
      role: "customer", // Least privilege: self-registration ALWAYS starts as customer
      passwordHash: hashPassword(input.password),
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(normalized, user.id);
    return user;
  }

  verifyCredentials(email: string, password: string): StoredUser | null {
    const userId = this.usersByEmail.get(email.toLowerCase());
    if (!userId) return null;
    const user = this.users.get(userId);
    if (!user) return null;
    return verifyPassword(password, user.passwordHash) ? user : null;
  }

  getUserById(userId: string): StoredUser | null {
    return this.users.get(userId) ?? null;
  }

  updateUserRole(userId: string, newRole: UserRole): StoredUser | null {
    const user = this.users.get(userId);
    if (!user) return null;
    user.role = newRole;
    return user;
  }

  createMfaChallenge(user: StoredUser, ttlSeconds = 300): {
    challengeId: string;
    simulatedCode: string;
    expiresInSeconds: number;
  } {
    const code = generateMfaCode();
    const challenge: MfaChallenge = {
      id: `mfa_${randomUUID().slice(0, 12)}`,
      userId: user.id,
      tenantId: user.tenantId,
      codeHash: sha256Hex(code),
      attempts: 0,
      maxAttempts: 5,
      used: false,
      expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    this.mfaChallenges.set(challenge.id, challenge);
    return {
      challengeId: challenge.id,
      simulatedCode: code,
      expiresInSeconds: ttlSeconds,
    };
  }

  verifyMfaChallenge(
    challengeId: string,
    code: string
  ): { ok: true; user: StoredUser } | { ok: false; reason: string } {
    const ch = this.mfaChallenges.get(challengeId);
    if (!ch) return { ok: false, reason: "MFA_NOT_FOUND" };
    if (ch.used) return { ok: false, reason: "MFA_ALREADY_USED" };
    if (Math.floor(Date.now() / 1000) >= ch.expiresAt) {
      return { ok: false, reason: "MFA_EXPIRED" };
    }
    if (ch.attempts >= ch.maxAttempts) {
      return { ok: false, reason: "MFA_MAX_ATTEMPTS" };
    }

    ch.attempts += 1;
    const match = safeCompareHex(sha256Hex(code.trim()), ch.codeHash);
    if (!match) return { ok: false, reason: "MFA_INVALID_CODE" };

    ch.used = true;
    const user = this.users.get(ch.userId);
    if (!user) return { ok: false, reason: "USER_NOT_FOUND" };
    return { ok: true, user };
  }

  createSession(
    user: StoredUser,
    options?: { mfaVerified?: boolean; ttlSeconds?: number }
  ): { session: SessionRecord; refreshToken: string } {
    const refreshToken = generateOpaqueToken(32);
    const now = Math.floor(Date.now() / 1000);
    const session: SessionRecord = {
      id: `ses_${randomUUID().slice(0, 12)}`,
      userId: user.id,
      tenantId: user.tenantId,
      currentRefreshHash: sha256Hex(refreshToken),
      previousRefreshHashes: new Set<string>(),
      mfaVerified: options?.mfaVerified ?? true,
      reauthAt: now,
      revoked: false,
      createdAt: new Date().toISOString(),
      expiresAt: now + (options?.ttlSeconds ?? 7 * 24 * 3600),
    };
    this.sessions.set(session.id, session);
    return { session, refreshToken };
  }

  getSession(sessionId: string): SessionRecord | null {
    return this.sessions.get(sessionId) ?? null;
  }

  rotateRefreshToken(
    sessionId: string,
    presentedRefreshToken: string
  ):
    | { ok: true; session: SessionRecord; newRefreshToken: string; user: StoredUser }
    | { ok: false; reason: "NOT_FOUND" | "REVOKED" | "EXPIRED" | "REUSE_DETECTED" | "INVALID_TOKEN"; session?: SessionRecord } {
    const session = this.sessions.get(sessionId);
    if (!session) return { ok: false, reason: "NOT_FOUND" };
    if (session.revoked) return { ok: false, reason: "REVOKED", session };
    if (Math.floor(Date.now() / 1000) >= session.expiresAt) {
      session.revoked = true;
      session.revokedReason = "EXPIRED";
      return { ok: false, reason: "EXPIRED", session };
    }

    const presentedHash = sha256Hex(presentedRefreshToken);
    if (session.previousRefreshHashes.has(presentedHash)) {
      // Refresh token replay detected -> revoke entire session immediately!
      session.revoked = true;
      session.revokedReason = "TOKEN_REUSE_DETECTED";
      return { ok: false, reason: "REUSE_DETECTED", session };
    }

    if (!safeCompareHex(presentedHash, session.currentRefreshHash)) {
      return { ok: false, reason: "INVALID_TOKEN", session };
    }

    const user = this.users.get(session.userId);
    if (!user) return { ok: false, reason: "NOT_FOUND", session };

    const newRefreshToken = generateOpaqueToken(32);
    session.previousRefreshHashes.add(session.currentRefreshHash);
    session.currentRefreshHash = sha256Hex(newRefreshToken);
    return { ok: true, session, newRefreshToken, user };
  }

  revokeSession(sessionId: string, reason = "LOGOUT"): SessionRecord | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    session.revoked = true;
    session.revokedReason = reason;
    return session;
  }

  touchReauth(sessionId: string, timestampSeconds = Math.floor(Date.now() / 1000)): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.reauthAt = timestampSeconds;
    }
  }
}

