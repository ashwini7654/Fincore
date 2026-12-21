import { Router } from "express";
import { z } from "zod";
import type { NotificationAdapter } from "./notifications.js";
import type { PaymentProviderAdapter } from "./payment-provider.js";
import {
  CircuitBreaker,
  IntegrationError,
  retryWithBackoff,
} from "./resilience.js";
import {
  verifyWebhookSignature,
  type WebhookEventStore,
} from "./webhooks.js";

const createPaymentSchema = z.object({
  amountCents: z.number().int().positive().max(2_500_000),
  currency: z.enum(["USD", "EUR", "GBP"]),
});

const refundSchema = z.object({
  amountCents: z.number().int().positive(),
});

const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(3).max(100),
  eventType: z.enum([
    "payment.created",
    "payment.captured",
    "payment.refunded",
    "payment.failed",
  ]),
  providerPaymentId: z.string().trim().min(1).optional(),
  tenantId: z.string().trim().min(1).default("tenant_alpha"),
});

const notificationSchema = z.object({
  channel: z.enum(["email", "sms", "in_app"]),
  recipient: z.string().trim().min(3).max(120),
  templateId: z.string().trim().min(2).max(60),
  subject: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(500),
});

export function createIntegrationsRouter(params: {
  payments: PaymentProviderAdapter;
  notifications: NotificationAdapter;
  webhookStore: WebhookEventStore;
  webhookSecret: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  circuitBreaker?: CircuitBreaker;
}): Router {
  const {
    payments,
    notifications,
    webhookStore,
    webhookSecret,
    timeoutMs = 2000,
    maxRetries = 2,
    retryBaseDelayMs = 20,
    circuitBreaker = new CircuitBreaker(3, 15_000),
  } = params;

  const router = Router();

  const ctx = (req: { header: (name: string) => string | undefined }, res: { locals: Record<string, unknown> }) => ({
    tenantId: req.header("x-tenant-id")?.trim() || "tenant_alpha",
    correlationId: String(res.locals.correlationId ?? "corr-int"),
  });

  router.post("/payments/intents", async (req, res) => {
    const parsed = createPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid payment intent payload." } });
      return;
    }
    const { tenantId, correlationId } = ctx(req, res);
    try {
      const { result, attempts } = await retryWithBackoff(
        () =>
          payments.createPaymentIntent({
            tenantId,
            ...parsed.data,
            correlationId,
          }),
        { maxRetries, baseDelayMs: retryBaseDelayMs, timeoutMs, label: "payment-provider", circuitBreaker }
      );
      res.status(201).json({
        data: result,
        meta: { attempts, provider: payments.name, circuitState: circuitBreaker.getState(), correlationId },
      });
    } catch (err) {
      const code = err instanceof IntegrationError ? err.code : "PROVIDER_ERROR";
      const status = err instanceof IntegrationError ? err.statusCode : 502;
      const msg = err instanceof IntegrationError ? err.message : "Payment provider failed.";
      res.status(status).json({ error: { code, message: msg, correlationId } });
    }
  });

  router.post("/payments/:id/capture", async (req, res) => {
    const { tenantId, correlationId } = ctx(req, res);
    try {
      const captured = await payments.capturePayment(tenantId, req.params.id, correlationId);
      res.status(200).json({ data: captured, meta: { correlationId } });
    } catch (err) {
      const code = err instanceof IntegrationError ? err.code : "PROVIDER_ERROR";
      const status = err instanceof IntegrationError ? err.statusCode : 502;
      const msg = err instanceof IntegrationError ? err.message : "Capture failed.";
      res.status(status).json({ error: { code, message: msg, correlationId } });
    }
  });

  router.post("/payments/:id/refund", async (req, res) => {
    const parsed = refundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid refund amount." } });
      return;
    }
    const { tenantId, correlationId } = ctx(req, res);
    try {
      const refunded = await payments.refundPayment(
        tenantId,
        req.params.id,
        parsed.data.amountCents,
        correlationId
      );
      res.status(200).json({ data: refunded, meta: { correlationId } });
    } catch (err) {
      const code = err instanceof IntegrationError ? err.code : "PROVIDER_ERROR";
      const status = err instanceof IntegrationError ? err.statusCode : 502;
      const msg = err instanceof IntegrationError ? err.message : "Refund failed.";
      res.status(status).json({ error: { code, message: msg, correlationId } });
    }
  });

  router.get("/payments/:id", async (req, res) => {
    const { tenantId, correlationId } = ctx(req, res);
    const payment = await payments.getPaymentStatus(tenantId, req.params.id);
    if (!payment) {
      res.status(404).json({ error: { code: "PAYMENT_NOT_FOUND", message: "Payment not found.", correlationId } });
      return;
    }
    res.status(200).json({ data: payment, meta: { correlationId } });
  });

  router.post("/webhooks/payment", (req, res) => {
    const { correlationId } = ctx(req, res);
    const rawBody =
      typeof res.locals.rawBody === "string"
        ? res.locals.rawBody
        : JSON.stringify(req.body ?? {});

    const verified = verifyWebhookSignature({
      secret: webhookSecret,
      timestampHeader: req.header("x-webhook-timestamp"),
      signatureHeader: req.header("x-webhook-signature"),
      rawBody,
    });
    if (!verified.ok) {
      res.status(401).json({
        error: { code: verified.code, message: verified.message, correlationId },
      });
      return;
    }

    const parsed = webhookPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid webhook payload.", correlationId },
      });
      return;
    }

    const { duplicate, log } = webhookStore.recordIfNew({
      eventId: parsed.data.eventId,
      eventType: parsed.data.eventType,
      providerPaymentId: parsed.data.providerPaymentId,
      tenantId: parsed.data.tenantId,
      correlationId,
    });

    res.status(200).json({
      data: {
        accepted: true,
        duplicate,
        eventId: log.eventId,
        outcome: log.outcome,
      },
      meta: { correlationId },
    });
  });

  router.get("/events", (req, res) => {
    const { tenantId } = ctx(req, res);
    res.status(200).json({ data: webhookStore.listLogs(tenantId) });
  });

  router.post("/notifications", async (req, res) => {
    const parsed = notificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid notification payload." },
      });
      return;
    }
    const { tenantId, correlationId } = ctx(req, res);
    const rec = await notifications.send({
      tenantId,
      ...parsed.data,
      correlationId,
    });
    res.status(201).json({ data: rec, meta: { correlationId } });
  });

  router.get("/notifications", (req, res) => {
    const { tenantId } = ctx(req, res);
    res.status(200).json({ data: notifications.list(tenantId) });
  });

  return router;
}

