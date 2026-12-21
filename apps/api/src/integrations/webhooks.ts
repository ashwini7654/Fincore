import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook security & idempotent event ingestion:
 * - Verifies HMAC-SHA256 signature over `${timestamp}.${rawBody}` using timingSafeEqual
 * - Enforces replay window (default 300 seconds)
 * - Deduplicates repeated `eventId` deliveries idempotently
 * - Persists sanitized metadata only (no signatures, secrets, or raw PII)
 */

export function computeWebhookSignature(
  secret: string,
  timestampSeconds: string,
  rawBody: string
): string {
  return createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
}

export function verifyWebhookSignature(params: {
  secret: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const tolerance = params.toleranceSeconds ?? 300;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (!params.timestampHeader || !params.signatureHeader) {
    return {
      ok: false,
      code: "MISSING_WEBHOOK_HEADERS",
      message: "Missing webhook timestamp or signature header.",
    };
  }

  const ts = Number.parseInt(params.timestampHeader, 10);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > tolerance) {
    return {
      ok: false,
      code: "WEBHOOK_TIMESTAMP_EXPIRED",
      message: "Webhook timestamp is outside the allowed replay window.",
    };
  }

  const expected = computeWebhookSignature(
    params.secret,
    params.timestampHeader,
    params.rawBody
  );
  const provided = params.signatureHeader.replace(/^sha256=/i, "").trim();

  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(provided, "hex");
  if (
    expectedBuf.length === 0 ||
    expectedBuf.length !== providedBuf.length ||
    !timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return {
      ok: false,
      code: "INVALID_WEBHOOK_SIGNATURE",
      message: "Webhook signature verification failed.",
    };
  }

  return { ok: true };
}

export interface WebhookEventLog {
  eventId: string;
  eventType: string;
  providerPaymentId?: string;
  tenantId: string;
  outcome: "processed" | "duplicate_ignored";
  correlationId: string;
  receivedAt: string;
}

export class WebhookEventStore {
  private processedIds = new Set<string>();
  private logs: WebhookEventLog[] = [];

  recordIfNew(entry: {
    eventId: string;
    eventType: string;
    providerPaymentId?: string;
    tenantId: string;
    correlationId: string;
  }): { duplicate: boolean; log: WebhookEventLog } {
    const duplicate = this.processedIds.has(entry.eventId);
    if (!duplicate) {
      this.processedIds.add(entry.eventId);
    }
    const log: WebhookEventLog = {
      eventId: entry.eventId,
      eventType: entry.eventType,
      providerPaymentId: entry.providerPaymentId,
      tenantId: entry.tenantId,
      outcome: duplicate ? "duplicate_ignored" : "processed",
      correlationId: entry.correlationId,
      receivedAt: new Date().toISOString(),
    };
    this.logs.unshift(log);
    return { duplicate, log };
  }

  listLogs(tenantId?: string): WebhookEventLog[] {
    return tenantId ? this.logs.filter((l) => l.tenantId === tenantId) : [...this.logs];
  }
}

