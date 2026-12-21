import type { NextFunction, Request, Response } from "express";
import type { ImmutableAuditLog } from "./audit.js";
import type { AuthStore } from "./auth.store.js";
import { verifyAccessToken } from "./crypto.js";
import { hasPermission, type AuthActor, type Permission } from "./roles.js";

export function getActor(res: Response): AuthActor {
  const actor = res.locals.auth as AuthActor | undefined;
  if (!actor) {
    throw new Error("Auth actor missing; ensure requireAuth ran first.");
  }
  return actor;
}

export function requireAuth(store: AuthStore, jwtSecret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header("authorization") ?? "";
    if (!header.startsWith("Bearer ")) {
      res.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "Missing or malformed bearer access token.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }

    const token = header.slice(7).trim();
    const payload = verifyAccessToken(token, jwtSecret);
    if (!payload) {
      res.status(401).json({
        error: {
          code: "INVALID_OR_EXPIRED_TOKEN",
          message: "Access token is invalid or expired.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }

    const session = store.getSession(payload.sid);
    if (!session || session.revoked || session.userId !== payload.sub) {
      res.status(401).json({
        error: {
          code: "SESSION_REVOKED",
          message: "Session is no longer active. Please sign in again.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }

    res.locals.auth = {
      userId: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
      sessionId: payload.sid,
      mfaVerified: payload.mfaVerified,
      reauthAt: payload.reauthAt,
    } satisfies AuthActor;
    next();
  };
}

export function requireMfa() {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const actor = getActor(res);
    if (!actor.mfaVerified) {
      res.status(403).json({
        error: {
          code: "MFA_REQUIRED",
          message: "Multi-factor verification is required for this endpoint.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }
    next();
  };
}

export function requirePermission(
  permission: Permission,
  auditLog: ImmutableAuditLog
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const actor = getActor(res);
    if (!hasPermission(actor.role, permission)) {
      auditLog.append({
        tenantId: actor.tenantId,
        actorId: actor.userId,
        actorRole: actor.role,
        action: "AUTHZ_DENIED",
        targetType: "route",
        targetId: `${req.method} ${req.path}`,
        correlationId: String(res.locals.correlationId ?? ""),
        metadata: { requiredPermission: permission },
      });
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "You do not have permission to perform this action.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }
    next();
  };
}

export function requireRecentReauth(maxAgeSeconds = 300) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const actor = getActor(res);
    const now = Math.floor(Date.now() / 1000);
    if (now - actor.reauthAt > maxAgeSeconds) {
      res.status(403).json({
        error: {
          code: "REAUTH_REQUIRED",
          message:
            "Please re-authenticate with your password before completing this sensitive action.",
          correlationId: String(res.locals.correlationId ?? ""),
        },
      });
      return;
    }
    next();
  };
}

import type { Redis } from "ioredis";
import { checkRedisRateLimit } from "../cache/redis.js";

/**
 * Sliding-window in-memory rate limiter (or Redis-backed when `redis` is passed)
 * for auth & AI endpoints.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  redis?: Redis | null;
}) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const actorId = (res.locals.auth as AuthActor | undefined)?.userId;
    const key = `rl:${options.keyPrefix}:${actorId ?? req.ip ?? "anon"}`;

    if (options.redis) {
      checkRedisRateLimit(options.redis, key, options.windowMs, options.maxRequests)
        .then((result) => {
          if (!result.allowed) {
            res.setHeader("Retry-After", String(result.retryAfterSec));
            res.status(429).json({
              error: {
                code: "RATE_LIMITED",
                message: "Too many requests. Please wait before retrying.",
                correlationId: String(res.locals.correlationId ?? ""),
              },
            });
            return;
          }
          next();
        })
        .catch(() => {
          // Graceful fallback to in-memory limiter if Redis blips
          applyInMemory();
        });
      return;
    }

    applyInMemory();

    function applyInMemory(): void {
      const now = Date.now();
      const cutoff = now - options.windowMs;
      const hits = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

      if (hits.length >= options.maxRequests) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((hits[0] + options.windowMs - now) / 1000)
        );
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please wait before retrying.",
            correlationId: String(res.locals.correlationId ?? ""),
          },
        });
        return;
      }

      hits.push(now);
      buckets.set(key, hits);
      next();
    }
  };
}

