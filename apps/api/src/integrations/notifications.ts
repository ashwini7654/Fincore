import { randomUUID } from "node:crypto";

export type NotificationChannel = "email" | "sms" | "in_app";
export type DeliveryStatus = "queued" | "delivered" | "failed";

export interface NotificationDeliveryRecord {
  id: string;
  tenantId: string;
  channel: NotificationChannel;
  recipientMasked: string; // Masked so raw email/phone PII is never stored in logs
  templateId: string;
  status: DeliveryStatus;
  correlationId: string;
  createdAt: string;
}

export interface NotificationAdapter {
  send(input: {
    tenantId: string;
    channel: NotificationChannel;
    recipient: string;
    templateId: string;
    subject: string;
    body: string;
    correlationId: string;
  }): Promise<NotificationDeliveryRecord>;
  list(tenantId: string): NotificationDeliveryRecord[];
}

function maskRecipient(channel: NotificationChannel, raw: string): string {
  if (channel === "email") {
    const [local, domain] = raw.split("@");
    if (!domain) return "***";
    return `${(local ?? "").slice(0, 2)}***@${domain}`;
  }
  if (channel === "sms") {
    return `***${raw.slice(-4)}`;
  }
  return raw;
}

/**
 * Local sandbox/mock notification delivery adapter for email, SMS, and in-app alerts.
 */
export class MockNotificationAdapter implements NotificationAdapter {
  private records: NotificationDeliveryRecord[] = [];

  async send(input: {
    tenantId: string;
    channel: NotificationChannel;
    recipient: string;
    templateId: string;
    subject: string;
    body: string;
    correlationId: string;
  }): Promise<NotificationDeliveryRecord> {
    const rec: NotificationDeliveryRecord = {
      id: `ntf_${randomUUID().slice(0, 10)}`,
      tenantId: input.tenantId,
      channel: input.channel,
      recipientMasked: maskRecipient(input.channel, input.recipient),
      templateId: input.templateId,
      status: "delivered",
      correlationId: input.correlationId,
      createdAt: new Date().toISOString(),
    };
    this.records.unshift(rec);
    return { ...rec };
  }

  list(tenantId: string): NotificationDeliveryRecord[] {
    return this.records.filter((r) => r.tenantId === tenantId);
  }
}

