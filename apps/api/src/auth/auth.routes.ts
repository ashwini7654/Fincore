import { Router } from "express";
import { z } from "zod";
import type { ImmutableAuditLog } from "./audit.js";
import {
  createRateLimiter,
  getActor,
  requireAuth,
  requireMfa,
  requirePermission,
  requireRecentReauth,
} from "./auth.middleware.js";
import { toSafeUser, type AuthStore } from "./auth.store.js";
import { signAccessToken } from "./crypto.js";
import { canAccessTenantResource } from "./roles.js";

const registerSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(80),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters.")
    .max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

const mfaVerifySchema = z.object({
  challengeId: z.string().trim().min(1),
  code: z.string().trim().regex(/^\d{6}$/, "MFA code must be 6 digits."),
});

const refreshSchema = z.object({
  sessionId: z.string().trim().min(1),
  refreshToken: z.string().trim().min(16),
});

const reauthSchema = z.object({
  password: z.string().min(1).max(128),
});

const changeRoleSchema = z.object({
  role: z.enum([
    "customer",
    "support_agent",
    "ops_analyst",
    "finance_admin",
    "platform_admin",
  ]),
});

const confirmTxSchema = z.object({
  transferId: z.string().trim().min(1),
  amountCents: z.number().int().positive(),
  currency: z.enum(["USD", "EUR", "GBP"]),
  confirmed: z.literal(true),
});

const HIGH_VALUE_THRESHOLD_CENTS = 100_000; // $1,000.00 requires recent re-auth

export function createAuthRouter(params: {
  store: AuthStore;
  auditLog: ImmutableAuditLog;
  jwtSecret: string;
  accessTokenTtlSeconds?: number;
  reauthMaxAgeSeconds?: number;
  authRateLimitMax?: number;
}): Router {
  const {
    store,
    auditLog,
    jwtSecret,
    accessTokenTtlSeconds = 900,
    reauthMaxAgeSeconds = 300,
    authRateLimitMax = 30,
  } = params;

  const router = Router();
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: authRateLimitMax,
    keyPrefix: "auth",
  });

  const corr = (res: { locals: Record<string, unknown> }) =>
    String(res.locals.correlationId ?? "");

  router.post("/auth/register", authLimiter, (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid registration payload.",
          details: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
          correlationId: corr(res),
        },
      });
      return;
    }

    try {
      const user = store.registerUser(parsed.data);
      auditLog.append({
        tenantId: user.tenantId,
        actorId: user.id,
        actorRole: user.role,
        action: "USER_REGISTERED",
        targetType: "user",
        targetId: user.id,
        correlationId: corr(res),
      });
      res.status(201).json({
        data: toSafeUser(user),
        meta: { correlationId: corr(res), simulated: true },
      });
    } catch {
      res.status(409).json({
        error: {
          code: "EMAIL_EXISTS",
          message: "An account with that email already exists.",
          correlationId: corr(res),
        },
      });
    }
  });

  router.post("/auth/login", authLimiter, (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Valid email and password are required.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const user = store.verifyCredentials(parsed.data.email, parsed.data.password);
    if (!user) {
      auditLog.append({
        tenantId: "unknown",
        actorId: "anonymous",
        actorRole: "none",
        action: "LOGIN_FAILED",
        targetType: "auth",
        targetId: "login",
        correlationId: corr(res),
        metadata: { reason: "INVALID_CREDENTIALS" },
      });
      res.status(401).json({
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const challenge = store.createMfaChallenge(user);
    auditLog.append({
      tenantId: user.tenantId,
      actorId: user.id,
      actorRole: user.role,
      action: "MFA_CHALLENGE_ISSUED",
      targetType: "mfa_challenge",
      targetId: challenge.challengeId,
      correlationId: corr(res),
    });

    const isProd = process.env.NODE_ENV === "production";
    res.status(200).json({
      data: {
        mfaRequired: true,
        challengeId: challenge.challengeId,
        expiresInSeconds: challenge.expiresInSeconds,
        // Simulated MFA code exposed ONLY outside production for testing/demo
        ...(isProd ? {} : { simulatedMfaCode: challenge.simulatedCode }),
      },
      meta: { correlationId: corr(res), simulated: true },
    });
  });

  router.post("/auth/mfa/verify", authLimiter, (req, res) => {
    const parsed = mfaVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Valid challengeId and 6-digit MFA code are required.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const result = store.verifyMfaChallenge(
      parsed.data.challengeId,
      parsed.data.code
    );
    if (!result.ok) {
      auditLog.append({
        tenantId: "unknown",
        actorId: "anonymous",
        actorRole: "none",
        action: "MFA_FAILED",
        targetType: "mfa_challenge",
        targetId: parsed.data.challengeId,
        correlationId: corr(res),
        metadata: { reason: result.reason },
      });
      res.status(401).json({
        error: {
          code: result.reason,
          message: "MFA verification failed.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const { session, refreshToken } = store.createSession(result.user, {
      mfaVerified: true,
    });
    const accessToken = signAccessToken(
      {
        sub: result.user.id,
        tenantId: result.user.tenantId,
        role: result.user.role,
        sid: session.id,
        mfaVerified: true,
        reauthAt: session.reauthAt,
      },
      jwtSecret,
      accessTokenTtlSeconds
    );

    auditLog.append({
      tenantId: result.user.tenantId,
      actorId: result.user.id,
      actorRole: result.user.role,
      action: "MFA_VERIFIED",
      targetType: "session",
      targetId: session.id,
      correlationId: corr(res),
    });

    res.status(200).json({
      data: {
        user: toSafeUser(result.user),
        sessionId: session.id,
        accessToken,
        refreshToken,
        expiresInSeconds: accessTokenTtlSeconds,
      },
      meta: { correlationId: corr(res), simulated: true },
    });
  });

  router.post("/auth/refresh", authLimiter, (req, res) => {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "sessionId and refreshToken are required.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const rotated = store.rotateRefreshToken(
      parsed.data.sessionId,
      parsed.data.refreshToken
    );
    if (!rotated.ok) {
      if (rotated.reason === "REUSE_DETECTED" && rotated.session) {
        auditLog.append({
          tenantId: rotated.session.tenantId,
          actorId: rotated.session.userId,
          actorRole: "unknown",
          action: "TOKEN_REUSE_DETECTED",
          targetType: "session",
          targetId: rotated.session.id,
          correlationId: corr(res),
          metadata: { sessionRevoked: true },
        });
      }
      res.status(401).json({
        error: {
          code:
            rotated.reason === "REUSE_DETECTED"
              ? "TOKEN_REUSE_DETECTED"
              : "INVALID_REFRESH_TOKEN",
          message:
            rotated.reason === "REUSE_DETECTED"
              ? "Refresh token reuse detected. Session has been revoked."
              : "Refresh token is invalid, expired, or revoked.",
          correlationId: corr(res),
        },
      });
      return;
    }

    const accessToken = signAccessToken(
      {
        sub: rotated.user.id,
        tenantId: rotated.user.tenantId,
        role: rotated.user.role,
        sid: rotated.session.id,
        mfaVerified: rotated.session.mfaVerified,
        reauthAt: rotated.session.reauthAt,
      },
      jwtSecret,
      accessTokenTtlSeconds
    );

    auditLog.append({
      tenantId: rotated.user.tenantId,
      actorId: rotated.user.id,
      actorRole: rotated.user.role,
      action: "TOKEN_REFRESHED",
      targetType: "session",
      targetId: rotated.session.id,
      correlationId: corr(res),
    });

    res.status(200).json({
      data: {
        sessionId: rotated.session.id,
        accessToken,
        refreshToken: rotated.newRefreshToken,
        expiresInSeconds: accessTokenTtlSeconds,
      },
      meta: { correlationId: corr(res), simulated: true },
    });
  });

  router.post(
    "/auth/logout",
    requireAuth(store, jwtSecret),
    (req, res) => {
      const actor = getActor(res);
      store.revokeSession(actor.sessionId, "LOGOUT");
      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "SESSION_REVOKED",
        targetType: "session",
        targetId: actor.sessionId,
        correlationId: corr(res),
        metadata: { reason: "LOGOUT" },
      });
      res.status(200).json({
        data: { revoked: true },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.post(
    "/auth/reauth",
    requireAuth(store, jwtSecret),
    requireMfa(),
    (req, res) => {
      const parsed = reauthSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Password is required for re-authentication.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const actor = getActor(res);
      const user = store.getUserById(actor.userId);
      if (!user || !store.verifyCredentials(user.email, parsed.data.password)) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "REAUTH_FAILED",
          targetType: "session",
          targetId: actor.sessionId,
          correlationId: corr(res),
        });
        res.status(401).json({
          error: {
            code: "REAUTH_FAILED",
            message: "Re-authentication failed.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const now = Math.floor(Date.now() / 1000);
      store.touchReauth(actor.sessionId, now);
      const accessToken = signAccessToken(
        {
          sub: user.id,
          tenantId: user.tenantId,
          role: user.role,
          sid: actor.sessionId,
          mfaVerified: actor.mfaVerified,
          reauthAt: now,
        },
        jwtSecret,
        accessTokenTtlSeconds
      );

      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "REAUTH_SUCCESS",
        targetType: "session",
        targetId: actor.sessionId,
        correlationId: corr(res),
      });

      res.status(200).json({
        data: { accessToken, reauthAt: now },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.get("/auth/me", requireAuth(store, jwtSecret), (_req, res) => {
    const actor = getActor(res);
    const user = store.getUserById(actor.userId);
    if (!user) {
      res.status(404).json({
        error: { code: "NOT_FOUND", message: "User not found.", correlationId: corr(res) },
      });
      return;
    }
    res.status(200).json({
      data: toSafeUser(user),
      meta: { correlationId: corr(res), simulated: true },
    });
  });

  // Resource-level ownership & tenant isolation demo endpoint
  router.get(
    "/resources/:ownerId/wallet",
    requireAuth(store, jwtSecret),
    requireMfa(),
    (req, res) => {
      const actor = getActor(res);
      const owner = store.getUserById(req.params.ownerId);
      if (!owner) {
        res.status(404).json({
          error: { code: "NOT_FOUND", message: "Wallet owner not found.", correlationId: corr(res) },
        });
        return;
      }
      const allowed = canAccessTenantResource(
        actor,
        { tenantId: owner.tenantId, ownerId: owner.id },
        { allowSupportRead: true }
      );
      if (!allowed) {
        auditLog.append({
          tenantId: actor.tenantId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "AUTHZ_DENIED",
          targetType: "wallet",
          targetId: owner.id,
          correlationId: corr(res),
          metadata: { reason: "CROSS_USER_OR_TENANT" },
        });
        res.status(403).json({
          error: {
            code: "FORBIDDEN",
            message: "Access to this wallet resource is denied.",
            correlationId: corr(res),
          },
        });
        return;
      }
      res.status(200).json({
        data: {
          ownerId: owner.id,
          tenantId: owner.tenantId,
          simulatedBalance: "12450.75",
          currency: "USD",
        },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  // Sensitive action: high-value transaction confirmation (re-auth required >= $1,000)
  router.post(
    "/transactions/confirm",
    requireAuth(store, jwtSecret),
    requireMfa(),
    requirePermission("transfers:create_own", auditLog),
    (req, res) => {
      const parsed = confirmTxSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Explicit transaction confirmation payload is required.",
            correlationId: corr(res),
          },
        });
        return;
      }
      const actor = getActor(res);
      if (parsed.data.amountCents >= HIGH_VALUE_THRESHOLD_CENTS) {
        const now = Math.floor(Date.now() / 1000);
        if (now - actor.reauthAt > reauthMaxAgeSeconds) {
          res.status(403).json({
            error: {
              code: "REAUTH_REQUIRED",
              message:
                "High-value transfer confirmation requires recent re-authentication.",
              correlationId: corr(res),
            },
          });
          return;
        }
      }

      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "TX_CONFIRMED",
        targetType: "transfer",
        targetId: parsed.data.transferId,
        correlationId: corr(res),
        metadata: {
          amountCents: parsed.data.amountCents,
          currency: parsed.data.currency,
        },
      });

      res.status(200).json({
        data: {
          transferId: parsed.data.transferId,
          status: "confirmed",
          confirmedBy: actor.userId,
        },
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  // Sensitive admin action: role change (platform_admin + MFA + recent reauth)
  router.patch(
    "/admin/users/:userId/role",
    requireAuth(store, jwtSecret),
    requireMfa(),
    requirePermission("users:manage_roles", auditLog),
    requireRecentReauth(reauthMaxAgeSeconds),
    (req, res) => {
      const parsed = changeRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Valid target role is required.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const actor = getActor(res);
      const target = store.getUserById(req.params.userId);
      if (!target || target.tenantId !== actor.tenantId) {
        res.status(404).json({
          error: {
            code: "NOT_FOUND",
            message: "User not found in your tenant.",
            correlationId: corr(res),
          },
        });
        return;
      }

      const previousRole = target.role;
      store.updateUserRole(target.id, parsed.data.role);
      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "ROLE_CHANGED",
        targetType: "user",
        targetId: target.id,
        correlationId: corr(res),
        metadata: { previousRole, newRole: parsed.data.role },
      });

      res.status(200).json({
        data: toSafeUser(target),
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  router.get(
    "/audit-logs",
    requireAuth(store, jwtSecret),
    requireMfa(),
    requirePermission("audit:read", auditLog),
    (_req, res) => {
      const actor = getActor(res);
      res.status(200).json({
        data: auditLog.list({ tenantId: actor.tenantId }),
        meta: { correlationId: corr(res), simulated: true },
      });
    }
  );

  return router;
}

