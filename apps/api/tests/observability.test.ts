import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  emitStructuredLog,
  MetricsRegistry,
  sanitizeLogPayload,
} from "../src/observability/telemetry.js";

describe("Assessment 14 — Observability, PII Redaction & AI Kill-Switch", () => {
  it("propagates correlation and trace IDs across responses", async () => {
    const app = createApp();
    const res = await request(app)
      .get("/api/v1/core/status")
      .set("X-Correlation-Id", "corr-obs-001")
      .set("X-Trace-Id", "trace-obs-001");

    expect(res.status).toBe(200);
    expect(res.headers["x-correlation-id"]).toBe("corr-obs-001");
    expect(res.headers["x-trace-id"]).toBe("trace-obs-001");
    expect(res.body.meta.correlationId).toBe("corr-obs-001");
  });

  it("exposes Prometheus-compatible /metrics covering HTTP and AI counters", async () => {
    const metrics = new MetricsRegistry();
    const app = createApp({ metrics, aiEnabled: true });

    await request(app).get("/health");
    await request(app).post("/api/v1/ai/query").send({ query: "balance" });

    const res = await request(app).get("/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.text).toContain("fincore_http_requests_total");
    expect(res.text).toContain("fincore_ai_tokens_total 48");
    expect(res.text).toContain("fincore_transfers_total{outcome=\"posted\"}");
  });

  it("redacts PII, tokens, emails, account numbers, and raw prompts from logs", () => {
    const clean = sanitizeLogPayload({
      email: "user@example.com",
      rawPrompt: "Check account 123456789012",
      authorization: "Bearer sk-secret1234567890",
      note: "Contact alice@domain.test token Bearer abcdef12345 acct 987654321098",
    });

    expect(clean.email).toBe("[REDACTED]");
    expect(clean.rawPrompt).toBe("[REDACTED]");
    expect(clean.authorization).toBe("[REDACTED]");
    expect(String(clean.note)).not.toContain("alice@domain.test");
    expect(String(clean.note)).not.toContain("987654321098");

    const line = emitStructuredLog("info", "test_event", { password: "secret" });
    expect(line).not.toContain("secret");
  });

  it("degrades gracefully under AI_ENABLED=false kill-switch while core APIs stay up", async () => {
    const app = createApp({ aiEnabled: false });

    const aiRes = await request(app).post("/api/v1/ai/query").send({ query: "help" });
    expect(aiRes.status).toBe(503);
    expect(aiRes.body.error.code).toBe("AI_DISABLED");

    const coreRes = await request(app).get("/api/v1/core/status");
    expect(coreRes.status).toBe(200);
    expect(coreRes.body.data.coreBanking).toBe("operational");
    expect(coreRes.body.data.aiEnabled).toBe(false);

    const healthRes = await request(app).get("/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.aiEnabled).toBe(false);
  });
});

