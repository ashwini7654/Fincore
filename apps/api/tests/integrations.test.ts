import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { PaymentProviderAdapter } from "../src/integrations/payment-provider.js";
import { IntegrationError } from "../src/integrations/resilience.js";
import { computeWebhookSignature } from "../src/integrations/webhooks.js";

const WEBHOOK_SECRET = "test_webhook_secret_for_assessment_08";

describe("Assessment 08 — Payment, Webhook & Notification Integrations", () => {
  it("runs payment intent -> capture -> partial refund -> status lifecycle", async () => {
    const app = createApp({ webhookSecret: WEBHOOK_SECRET });

    const createRes = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .set("X-Correlation-Id", "corr-pay-001")
      .send({ amountCents: 10_000, currency: "USD" });
    expect(createRes.status).toBe(201);
    const pmtId = createRes.body.data.providerPaymentId as string;

    const captureRes = await request(app).post(
      `/api/v1/integrations/payments/${pmtId}/capture`
    );
    expect(captureRes.status).toBe(200);
    expect(captureRes.body.data.status).toBe("captured");

    const overRefund = await request(app)
      .post(`/api/v1/integrations/payments/${pmtId}/refund`)
      .send({ amountCents: 15_000 });
    expect(overRefund.status).toBe(422);

    const refundRes = await request(app)
      .post(`/api/v1/integrations/payments/${pmtId}/refund`)
      .send({ amountCents: 10_000 });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.status).toBe("refunded");
  });

  it("verifies HMAC webhook signatures, blocks forged/expired webhooks, and deduplicates replays", async () => {
    const app = createApp({ webhookSecret: WEBHOOK_SECRET });
    const rawBody = JSON.stringify({
      eventId: "evt_001",
      eventType: "payment.captured",
      providerPaymentId: "pmt_123",
      tenantId: "tenant_alpha",
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeWebhookSignature(WEBHOOK_SECRET, ts, rawBody);

    // Forged signature rejected
    const forged = await request(app)
      .post("/api/v1/integrations/webhooks/payment")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Timestamp", ts)
      .set("X-Webhook-Signature", "00".repeat(32))
      .send(rawBody);
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe("INVALID_WEBHOOK_SIGNATURE");

    // Expired timestamp replay rejected
    const oldTs = String(Math.floor(Date.now() / 1000) - 900);
    const oldSig = computeWebhookSignature(WEBHOOK_SECRET, oldTs, rawBody);
    const expired = await request(app)
      .post("/api/v1/integrations/webhooks/payment")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Timestamp", oldTs)
      .set("X-Webhook-Signature", oldSig)
      .send(rawBody);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe("WEBHOOK_TIMESTAMP_EXPIRED");

    // Valid webhook processed
    const first = await request(app)
      .post("/api/v1/integrations/webhooks/payment")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Timestamp", ts)
      .set("X-Webhook-Signature", sig)
      .send(rawBody);
    expect(first.status).toBe(200);
    expect(first.body.data.duplicate).toBe(false);
    expect(first.body.data.outcome).toBe("processed");

    // Replay of same eventId deduplicated idempotently
    const dup = await request(app)
      .post("/api/v1/integrations/webhooks/payment")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Timestamp", ts)
      .set("X-Webhook-Signature", sig)
      .send(rawBody);
    expect(dup.status).toBe(200);
    expect(dup.body.data.duplicate).toBe(true);
    expect(dup.body.data.outcome).toBe("duplicate_ignored");
  });

  it("masks recipient PII in notification logs", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/api/v1/integrations/notifications")
      .send({
        channel: "email",
        recipient: "alice.secret@example.com",
        templateId: "transfer_receipt",
        subject: "Transfer posted",
        body: "Your simulated transfer was posted.",
      });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("delivered");
    expect(res.body.data.recipientMasked).not.toContain("alice.secret");
    expect(res.body.data.recipientMasked).toContain("@example.com");
  });

  it("retries transient provider timeout and opens circuit breaker safely", async () => {
    let calls = 0;
    const flakyProvider: PaymentProviderAdapter = {
      name: "flaky-timeout-adapter",
      async createPaymentIntent() {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 80));
        throw new IntegrationError("PROVIDER_ERROR", "Should have timed out");
      },
      async capturePayment() {
        throw new IntegrationError("UNSUPPORTED", "unused", false, 500);
      },
      async refundPayment() {
        throw new IntegrationError("UNSUPPORTED", "unused", false, 500);
      },
      async getPaymentStatus() {
        return null;
      },
    };

    const app = createApp({
      payments: flakyProvider,
      timeoutMs: 25,
      maxRetries: 2,
      retryBaseDelayMs: 0,
    });

    const res = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .send({ amountCents: 1000, currency: "USD" });
    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe("PROVIDER_TIMEOUT");
    expect(calls).toBe(3); // 1 initial + 2 retries

    // Circuit breaker is now open (threshold=3 reached) -> fails fast with 503
    const fastFail = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .send({ amountCents: 1000, currency: "USD" });
    expect(fastFail.status).toBe(503);
    expect(fastFail.body.error.code).toBe("CIRCUIT_OPEN");
  });
});

