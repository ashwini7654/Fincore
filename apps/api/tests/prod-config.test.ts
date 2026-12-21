import type pg from "pg";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

const VALID_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://fincore_app:s3cr3tStrongPass99!@rds.internal:5432/fincore_db?sslmode=require",
  JWT_ACCESS_SECRET: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4",
  JWT_REFRESH_SECRET: "f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1",
  PAYMENT_WEBHOOK_SECRET: "w1x2y3z4a5b6c7d8e9f0g1h2i3j4k5l6m7n8o9p0q1r2s3t4",
  METRICS_TOKEN: "metrics-internal-token-1234567890",
};

describe("Phase 1 — Production Config Hardening, /ready & /metrics Auth", () => {
  it("fails fast in production when secrets or DATABASE_URL are missing or placeholders", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production" })
    ).toThrow(/Invalid production configuration/);

    expect(() =>
      loadConfig({
        ...VALID_PROD_ENV,
        JWT_ACCESS_SECRET: "short-secret",
      })
    ).toThrow(/JWT_ACCESS_SECRET must be at least 32 characters/);

    expect(() =>
      loadConfig({
        ...VALID_PROD_ENV,
        PAYMENT_WEBHOOK_SECRET: "change_me_to_something_long_enough_1234567890",
      })
    ).toThrow(/PAYMENT_WEBHOOK_SECRET cannot use a placeholder value/);

    expect(() =>
      loadConfig({
        ...VALID_PROD_ENV,
        DATABASE_URL: "postgresql://fincore:change_me_local_only@localhost:5432/fincore_db",
      })
    ).toThrow(/DATABASE_URL contains a placeholder password/);
  });

  it("loads valid production config without throwing", () => {
    const cfg = loadConfig(VALID_PROD_ENV);
    expect(cfg.nodeEnv).toBe("production");
    expect(cfg.databaseUrl).toContain("rds.internal");
    expect(cfg.metricsToken).toBe("metrics-internal-token-1234567890");
  });

  it("returns 200 from /ready when DB is reachable and 503 when unreachable", async () => {
    const okPool = {
      query: vi.fn().mockResolvedValue({ rows: [{ "?column?": 1 }] }),
    } as unknown as pg.Pool;

    const okApp = createApp({ pool: okPool });
    const okRes = await request(okApp).get("/ready");
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe("ready");
    expect(okRes.body.checks.database).toBe("ok");

    const badPool = {
      query: vi.fn().mockRejectedValue(new Error("connection refused")),
    } as unknown as pg.Pool;

    const badApp = createApp({ pool: badPool });
    const badRes = await request(badApp).get("/ready");
    expect(badRes.status).toBe(503);
    expect(badRes.body.status).toBe("not_ready");
    expect(badRes.body.checks.database).toBe("unreachable");
  });

  it("protects /metrics with bearer token when METRICS_TOKEN is configured", async () => {
    const config = loadConfig(VALID_PROD_ENV);
    const app = createApp({ config });

    const unauth = await request(app).get("/metrics");
    expect(unauth.status).toBe(401);

    const wrong = await request(app)
      .get("/metrics")
      .set("Authorization", "Bearer wrong-token");
    expect(wrong.status).toBe(401);

    const ok = await request(app)
      .get("/metrics")
      .set("Authorization", `Bearer ${VALID_PROD_ENV.METRICS_TOKEN}`);
    expect(ok.status).toBe(200);
    expect(ok.text).toContain("fincore_http_requests_total");
  });
});
