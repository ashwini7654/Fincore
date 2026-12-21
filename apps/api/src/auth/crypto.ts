import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { UserRole } from "./roles.js";

/**
 * Cryptographic primitives using Node.js built-in `crypto` (zero extra deps):
 * - Passwords hashed with scrypt + unique random salt, compared in constant time
 * - Refresh tokens & MFA codes stored strictly as SHA-256 hashes
 * - Access tokens signed with HS256 JWT; rejects algorithm confusion & expired tokens
 */

const SCRYPT_KEY_LEN = 64;
const JWT_ISSUER = "fincore-api";

export function hashPassword(plainPassword: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LEN);
  const expected = Buffer.from(hexDigest, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateMfaCode(): string {
  return String(randomInt(100_000, 1_000_000));
}

export function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface AccessTokenPayload {
  sub: string;
  tenantId: string;
  role: UserRole;
  sid: string;
  mfaVerified: boolean;
  reauthAt: number;
  iss: string;
  jti: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

function base64UrlDecode(data: string): string {
  return Buffer.from(data, "base64url").toString("utf8");
}

export function signAccessToken(
  claims: Omit<AccessTokenPayload, "iss" | "iat" | "exp" | "jti">,
  secret: string,
  ttlSeconds = 900
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadObj: AccessTokenPayload = {
    ...claims,
    iss: JWT_ISSUER,
    jti: randomBytes(12).toString("hex"),
    iat: now,
    exp: now + ttlSeconds,
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

export function verifyAccessToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): AccessTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; typ?: string };
  try {
    header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
  } catch {
    return null;
  }

  // Strictly block algorithm confusion (e.g., alg: "none" or RS256 downgrade)
  if (header.alg !== "HS256" || header.typ !== "JWT") return null;

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64)) as AccessTokenPayload;
    if (payload.iss !== JWT_ISSUER) return null;
    if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) return null;
    if (!payload.sub || !payload.sid || !payload.tenantId || !payload.role) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

