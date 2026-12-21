import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { ImmutableAuditLog } from "../src/auth/audit.js";
import { AuthStore } from "../src/auth/auth.store.js";
import { signAccessToken, verifyAccessToken } from "../src/auth/crypto.js";

const DEMO_PASS = "FinCore!Demo2026";
const JWT_SECRET = "test_secret_key_for_assessment_04_at_least_32_chars";

async function loginWithMfa(
  app: ReturnType<typeof createApp>,
  email: string,
  password = DEMO_PASS
) {
  const loginRes = await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password });
  expect(loginRes.status).toBe(200);
  const { challengeId, simulatedMfaCode } = loginRes.body.data;

  const mfaRes = await request(app)
    .post("/api/v1/auth/mfa/verify")
    .send({ challengeId, code: simulatedMfaCode });
  expect(mfaRes.status).toBe(200);
  return mfaRes.body.data as {
    accessToken: string;
    refreshToken: string;
    sessionId: string;
    user: { id: string; role: string; tenantId: string };
  };
}

describe("Assessment 04 — Auth, MFA, Session Rotation, RBAC & Audit Trail", () => {
  it("hashes passwords with scrypt (never stores plaintext) and completes login + MFA", async () => {
    const store = new AuthStore(true);
    const auditLog = new ImmutableAuditLog();
    const app = createApp({ store, auditLog, jwtSecret: JWT_SECRET });

    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "newuser@alpha.fincore.example",
      fullName: "New Synthetic User",
      password: "StrongPassword#123",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.role).toBe("customer");
    expect(reg.body.data.passwordHash).toBeUndefined();

    const stored = store.getUserById(reg.body.data.id)!;
    expect(stored.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(stored.passwordHash).not.toContain("StrongPassword#123");

    const auth = await loginWithMfa(
      app,
      "newuser@alpha.fincore.example",
      "StrongPassword#123"
    );
    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${auth.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe("newuser@alpha.fincore.example");
  });

  it("rejects invalid credentials, bad MFA code, and JWT algorithm confusion", async () => {
    const app = createApp({ jwtSecret: JWT_SECRET });

    const badLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "customer@alpha.fincore.example", password: "wrong-password" });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.code).toBe("INVALID_CREDENTIALS");

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "customer@alpha.fincore.example", password: DEMO_PASS });
    const badMfa = await request(app)
      .post("/api/v1/auth/mfa/verify")
      .send({ challengeId: loginRes.body.data.challengeId, code: "000000" });
    expect(badMfa.status).toBe(401);

    // Algorithm confusion attack ("alg": "none")
    const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const fakePayload = Buffer.from(JSON.stringify({ sub: "usr_admin_a", role: "platform_admin", exp: 9999999999 })).toString("base64url");
    expect(verifyAccessToken(`${noneHeader}.${fakePayload}.`, JWT_SECRET)).toBeNull();
  });

  it("rotates refresh tokens, revokes session on replay, and blocks logged-out/expired tokens", async () => {
    const auditLog = new ImmutableAuditLog();
    const app = createApp({ auditLog, jwtSecret: JWT_SECRET });

    const auth = await loginWithMfa(app, "customer@alpha.fincore.example");

    // 1. Valid refresh rotates token
    const refreshed = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ sessionId: auth.sessionId, refreshToken: auth.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.refreshToken).not.toBe(auth.refreshToken);

    // 2. Replaying old refresh token revokes ENTIRE session
    const replay = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ sessionId: auth.sessionId, refreshToken: auth.refreshToken });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("TOKEN_REUSE_DETECTED");

    // 3. Previously valid access token is now rejected due to session revocation
    const afterRevoke = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${refreshed.body.data.accessToken}`);
    expect(afterRevoke.status).toBe(401);
    expect(afterRevoke.body.error.code).toBe("SESSION_REVOKED");

    // 4. Expired access token rejected
    const expired = signAccessToken(
      {
        sub: auth.user.id,
        tenantId: "tenant_alpha",
        role: "customer",
        sid: auth.sessionId,
        mfaVerified: true,
        reauthAt: Math.floor(Date.now() / 1000),
      },
      JWT_SECRET,
      -10
    );
    const expRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expired}`);
    expect(expRes.status).toBe(401);

    expect(
      auditLog.list({ action: "TOKEN_REUSE_DETECTED" }).length
    ).toBeGreaterThanOrEqual(1);
  });

  it("enforces RBAC, resource ownership, and cross-tenant boundaries across all 5 roles", async () => {
    const app = createApp({ jwtSecret: JWT_SECRET });
    const custA = await loginWithMfa(app, "customer@alpha.fincore.example");
    const custB = await loginWithMfa(app, "customer@beta.fincore.example");
    const support = await loginWithMfa(app, "support@alpha.fincore.example");
    const ops = await loginWithMfa(app, "ops@alpha.fincore.example");
    const admin = await loginWithMfa(app, "admin@alpha.fincore.example");

    // Own wallet allowed
    expect(
      (await request(app).get("/api/v1/resources/usr_cust_a/wallet").set("Authorization", `Bearer ${custA.accessToken}`)).status
    ).toBe(200);

    // Cross-tenant access denied (even for platform_admin!)
    expect(
      (await request(app).get("/api/v1/resources/usr_cust_b/wallet").set("Authorization", `Bearer ${admin.accessToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/resources/usr_cust_a/wallet").set("Authorization", `Bearer ${custB.accessToken}`)).status
    ).toBe(403);

    // Support agent can read same-tenant wallet, cannot read audit logs
    expect(
      (await request(app).get("/api/v1/resources/usr_cust_a/wallet").set("Authorization", `Bearer ${support.accessToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get("/api/v1/audit-logs").set("Authorization", `Bearer ${support.accessToken}`)).status
    ).toBe(403);

    // Ops analyst can read audit logs, cannot manage roles
    expect(
      (await request(app).get("/api/v1/audit-logs").set("Authorization", `Bearer ${ops.accessToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).patch("/api/v1/admin/users/usr_cust_a/role").set("Authorization", `Bearer ${ops.accessToken}`).send({ role: "finance_admin" })).status
    ).toBe(403);

    // Platform admin CAN manage roles in same tenant
    const roleRes = await request(app)
      .patch("/api/v1/admin/users/usr_cust_a/role")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ role: "support_agent" });
    expect(roleRes.status).toBe(200);
    expect(roleRes.body.data.role).toBe("support_agent");
  });

  it("requires fresh re-authentication for high-value confirmations and role changes", async () => {
    const store = new AuthStore(true);
    const app = createApp({ store, jwtSecret: JWT_SECRET, reauthMaxAgeSeconds: 300 });
    const admin = await loginWithMfa(app, "admin@alpha.fincore.example");

    // Simulate stale reauthAt (10 minutes ago)
    const staleToken = signAccessToken(
      {
        sub: admin.user.id,
        tenantId: "tenant_alpha",
        role: "platform_admin",
        sid: admin.sessionId,
        mfaVerified: true,
        reauthAt: Math.floor(Date.now() / 1000) - 600,
      },
      JWT_SECRET,
      900
    );

    const deniedRole = await request(app)
      .patch("/api/v1/admin/users/usr_cust_a/role")
      .set("Authorization", `Bearer ${staleToken}`)
      .send({ role: "ops_analyst" });
    expect(deniedRole.status).toBe(403);
    expect(deniedRole.body.error.code).toBe("REAUTH_REQUIRED");

    const deniedHighValue = await request(app)
      .post("/api/v1/transactions/confirm")
      .set("Authorization", `Bearer ${staleToken}`)
      .send({ transferId: "trf_hv_01", amountCents: 250_000, currency: "USD", confirmed: true });
    expect(deniedHighValue.status).toBe(403);
    expect(deniedHighValue.body.error.code).toBe("REAUTH_REQUIRED");

    // Re-authenticate with password -> fresh token succeeds
    const reauth = await request(app)
      .post("/api/v1/auth/reauth")
      .set("Authorization", `Bearer ${staleToken}`)
      .send({ password: DEMO_PASS });
    expect(reauth.status).toBe(200);

    const confirmed = await request(app)
      .post("/api/v1/transactions/confirm")
      .set("Authorization", `Bearer ${reauth.body.data.accessToken}`)
      .send({ transferId: "trf_hv_01", amountCents: 250_000, currency: "USD", confirmed: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe("confirmed");
  });

  it("rate limits excessive auth attempts", async () => {
    const app = createApp({ jwtSecret: JWT_SECRET, authRateLimitMax: 2 });
    const r1 = await request(app).post("/api/v1/auth/login").send({ email: "a@b.com", password: "x" });
    const r2 = await request(app).post("/api/v1/auth/login").send({ email: "a@b.com", password: "x" });
    const r3 = await request(app).post("/api/v1/auth/login").send({ email: "a@b.com", password: "x" });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe("RATE_LIMITED");
  });
});

