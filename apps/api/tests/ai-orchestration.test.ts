import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  LlmProviderError,
  type LlmCallInput,
  type LlmCallResult,
  type LlmProvider,
} from "../src/ai/provider.js";
import { loadConfig } from "../src/config/env.js";

function makeConfig(overrides: Partial<ReturnType<typeof loadConfig>["ai"]> = {}) {
  const base = loadConfig({});
  return {
    ...base,
    ai: {
      ...base.ai,
      retryBaseDelayMs: 0,
      ...overrides,
    },
  };
}

describe("AI & Agentic Engineering Extension (/api/v1/ai)", () => {
  it("lists versioned prompt templates", async () => {
    const app = createApp({ config: makeConfig() });
    const res = await request(app).get("/api/v1/ai/prompts");

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(3);
    expect(res.body.data[0]).toHaveProperty("version", "1.0.0");
    expect(res.body.data[0]).toHaveProperty("owner");
  });

  it("returns validated structured output and records metadata without raw prompt text", async () => {
    const app = createApp({ config: makeConfig() });
    const sensitivePrompt = "Summarize wallet wal_usd_01 secret-note-xyz";

    const assistRes = await request(app)
      .post("/api/v1/ai/assist")
      .set("x-correlation-id", "corr-ai-001")
      .send({
        promptId: "fincore.transaction-summary",
        question: sensitivePrompt,
        walletId: "wal_usd_01",
      });

    expect(assistRes.status).toBe(200);
    expect(assistRes.body.meta.correlationId).toBe("corr-ai-001");
    expect(assistRes.body.data.usedFallback).toBe(false);
    expect(assistRes.body.data.output.groundedRecordIds).toContain("wal_usd_01");

    // Customer role cannot inspect AI run logs
    const forbiddenRuns = await request(app)
      .get("/api/v1/ai/runs")
      .set("x-user-role", "customer");
    expect(forbiddenRuns.status).toBe(403);

    // Ops role can inspect persisted metadata without raw prompt text
    const opsRuns = await request(app)
      .get("/api/v1/ai/runs?correlationId=corr-ai-001")
      .set("x-user-role", "ops_analyst");
    expect(opsRuns.status).toBe(200);
    expect(opsRuns.body.data).toHaveLength(1);
    const run = opsRuns.body.data[0];
    expect(run.correlationId).toBe("corr-ai-001");
    expect(run.outcome).toBe("success");
    expect(JSON.stringify(run)).not.toContain("secret-note-xyz");
  });

  it("validates AI request payload strictly", async () => {
    const app = createApp({ config: makeConfig() });
    const res = await request(app)
      .post("/api/v1/ai/assist")
      .send({ promptId: "unknown.prompt", question: "x" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("retries transient LLM errors with bounded backoff and falls back to mock on outage", async () => {
    let callCount = 0;
    const flakyProvider: LlmProvider = {
      name: "flaky-hosted",
      async generate(_input: LlmCallInput): Promise<LlmCallResult> {
        callCount += 1;
        throw new LlmProviderError("AI_TIMEOUT", "Provider timed out.", true);
      },
    };

    const app = createApp({
      config: makeConfig({ maxRetries: 2, fallbackToMock: true }),
      llmProvider: flakyProvider,
    });

    const res = await request(app)
      .post("/api/v1/ai/assist")
      .set("x-correlation-id", "corr-ai-timeout")
      .send({
        promptId: "fincore.dispute-triage",
        question: "Summarize open dispute dsp_201",
        disputeId: "dsp_201",
      });

    expect(res.status).toBe(200);
    expect(callCount).toBe(3); // 1 initial + 2 retries
    expect(res.body.data.attempts).toBe(3);
    expect(res.body.data.usedFallback).toBe(true);
    expect(res.body.data.output.groundedRecordIds).toContain("dsp_201");

    const runs = await request(app)
      .get("/api/v1/ai/runs?outcome=fallback_success")
      .set("x-user-role", "ops_analyst");
    expect(runs.body.data).toHaveLength(1);
    expect(runs.body.data[0].errorCode).toBe("AI_TIMEOUT");
  });

  it("returns safe 503 when fallback is disabled or AI feature is turned off", async () => {
    const failingProvider: LlmProvider = {
      name: "failing-hosted",
      async generate(): Promise<LlmCallResult> {
        throw new LlmProviderError("AI_HTTP_503", "Upstream unavailable.", false);
      },
    };

    const noFallbackApp = createApp({
      config: makeConfig({ fallbackToMock: false, maxRetries: 1 }),
      llmProvider: failingProvider,
    });
    const failRes = await request(noFallbackApp)
      .post("/api/v1/ai/assist")
      .send({
        promptId: "fincore.transfer-explainer",
        question: "Explain transfer trf_1001",
        transferId: "trf_1001",
      });
    expect(failRes.status).toBe(503);
    expect(failRes.body.error.code).toBe("AI_HTTP_503");

    const disabledApp = createApp({
      config: makeConfig({ enabled: false }),
    });
    const disabledRes = await request(disabledApp)
      .post("/api/v1/ai/assist")
      .send({
        promptId: "fincore.transaction-summary",
        question: "Summarize wallet activity",
      });
    expect(disabledRes.status).toBe(503);
    expect(disabledRes.body.error.code).toBe("AI_DISABLED");

    // Core API remains healthy & usable when AI is disabled
    const walletsRes = await request(disabledApp).get("/api/v1/wallets");
    expect(walletsRes.status).toBe(200);
  });
});

