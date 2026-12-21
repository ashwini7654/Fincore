import { randomUUID } from "node:crypto";
import { IntegrationError } from "./resilience.js";

export type ProviderPaymentStatus =
  | "requires_capture"
  | "captured"
  | "refunded"
  | "failed";

export interface ProviderPaymentRecord {
  providerPaymentId: string;
  tenantId: string;
  amountCents: number;
  currency: "USD" | "EUR" | "GBP";
  status: ProviderPaymentStatus;
  capturedCents: number;
  refundedCents: number;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentProviderAdapter {
  name: string;
  createPaymentIntent(input: {
    tenantId: string;
    amountCents: number;
    currency: "USD" | "EUR" | "GBP";
    correlationId: string;
  }): Promise<ProviderPaymentRecord>;
  capturePayment(tenantId: string, providerPaymentId: string, correlationId: string): Promise<ProviderPaymentRecord>;
  refundPayment(tenantId: string, providerPaymentId: string, amountCents: number, correlationId: string): Promise<ProviderPaymentRecord>;
  getPaymentStatus(tenantId: string, providerPaymentId: string): Promise<ProviderPaymentRecord | null>;
}

/**
 * Deterministic test-mode sandbox payment provider adapter.
 * Zero real payment rails or live banking credentials.
 */
export class MockPaymentProviderAdapter implements PaymentProviderAdapter {
  public readonly name = "sandbox-mock-payments";
  private payments = new Map<string, ProviderPaymentRecord>();

  async createPaymentIntent(input: {
    tenantId: string;
    amountCents: number;
    currency: "USD" | "EUR" | "GBP";
    correlationId: string;
  }): Promise<ProviderPaymentRecord> {
    const now = new Date().toISOString();
    const record: ProviderPaymentRecord = {
      providerPaymentId: `pmt_${randomUUID().slice(0, 10)}`,
      tenantId: input.tenantId,
      amountCents: input.amountCents,
      currency: input.currency,
      status: "requires_capture",
      capturedCents: 0,
      refundedCents: 0,
      correlationId: input.correlationId,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(record.providerPaymentId, record);
    return { ...record };
  }

  async capturePayment(
    tenantId: string,
    providerPaymentId: string,
    correlationId: string
  ): Promise<ProviderPaymentRecord> {
    const rec = this.payments.get(providerPaymentId);
    if (!rec || rec.tenantId !== tenantId) {
      throw new IntegrationError("PAYMENT_NOT_FOUND", "Provider payment not found.", false, 404);
    }
    if (rec.status !== "requires_capture") {
      throw new IntegrationError(
        "INVALID_STATE",
        `Cannot capture payment in "${rec.status}" status.`,
        false,
        409
      );
    }
    rec.status = "captured";
    rec.capturedCents = rec.amountCents;
    rec.correlationId = correlationId;
    rec.updatedAt = new Date().toISOString();
    return { ...rec };
  }

  async refundPayment(
    tenantId: string,
    providerPaymentId: string,
    amountCents: number,
    correlationId: string
  ): Promise<ProviderPaymentRecord> {
    const rec = this.payments.get(providerPaymentId);
    if (!rec || rec.tenantId !== tenantId) {
      throw new IntegrationError("PAYMENT_NOT_FOUND", "Provider payment not found.", false, 404);
    }
    if (rec.status !== "captured") {
      throw new IntegrationError(
        "INVALID_STATE",
        "Only captured payments can be refunded.",
        false,
        422
      );
    }
    if (amountCents <= 0 || rec.refundedCents + amountCents > rec.capturedCents) {
      throw new IntegrationError(
        "REFUND_EXCEEDS_CAPTURED",
        "Refund amount exceeds captured amount.",
        false,
        422
      );
    }
    rec.refundedCents += amountCents;
    if (rec.refundedCents === rec.capturedCents) {
      rec.status = "refunded";
    }
    rec.correlationId = correlationId;
    rec.updatedAt = new Date().toISOString();
    return { ...rec };
  }

  async getPaymentStatus(
    tenantId: string,
    providerPaymentId: string
  ): Promise<ProviderPaymentRecord | null> {
    const rec = this.payments.get(providerPaymentId);
    if (!rec || rec.tenantId !== tenantId) return null;
    return { ...rec };
  }
}

