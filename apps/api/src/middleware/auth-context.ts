import type { NextFunction, Request, Response } from "express";
import { Errors } from "../lib/errors.js";
import type { UserRole } from "../domain/types.js";

/**
 * Lightweight request identity/role context for Assessment 02 API boundaries.
 * NOTE: Header-based role simulation (`x-user-role`) is strictly for local
 * assessment testing. Full JWT authentication, refresh/revocation, MFA, and
 * signed claims replace this middleware in Assessment 04.
 */

const VALID_ROLES = new Set<UserRole>([
  "customer",
  "support_agent",
  "ops_analyst",
  "finance_admin",
  "platform_admin",
]);

export function attachAuthContext(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const rawRole = req.header("x-user-role")?.trim().toLowerCase();
  const role: UserRole =
    rawRole && VALID_ROLES.has(rawRole as UserRole)
      ? (rawRole as UserRole)
      : "customer";

  const userId = req.header("x-user-id")?.trim() || "usr_demo_01";
  res.locals.auth = { userId, role };
  next();
}

export function getAuthContext(res: Response): { userId: string; role: UserRole } {
  const auth = res.locals.auth as { userId: string; role: UserRole } | undefined;
  return auth ?? { userId: "usr_demo_01", role: "customer" };
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const auth = getAuthContext(res);
    if (!allowedRoles.includes(auth.role)) {
      next(
        Errors.forbidden(
          `Role "${auth.role}" is not permitted to perform this operation.`
        )
      );
      return;
    }
    next();
  };
}

