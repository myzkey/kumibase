import { ValidationError } from "../shared/errors.ts";

export const INTEGRATION_SCOPES = ["employees:read", "attendance:read", "forecast:simulate"] as const;
export type IntegrationScope = (typeof INTEGRATION_SCOPES)[number];
export const WEBHOOK_EVENTS = [
  "employee.register",
  "employee.rename",
  "employee.retire",
  "punch.record",
  "punch.correct",
  "punch.void",
  "request.submit",
  "request.approve",
  "request.reject",
  "request.withdraw",
  "closing.close",
  "closing.reopen",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export type IntegrationToken = {
  id: string;
  tenantId: string;
  ownerUserId: string;
  name: string;
  tokenHash: string;
  scopes: IntegrationScope[];
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
};
export type WebhookEndpoint = {
  id: string;
  tenantId: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  secretCipher: string;
  enabled: boolean;
  version: number;
  createdAt: number;
};
export type WebhookDelivery = {
  tenantId: string;
  endpointId: string;
  eventId: string;
  eventType: WebhookEvent;
  payload: string;
  endpointVersion: number;
  status: "pending" | "inflight" | "succeeded" | "failed" | "cancelled";
  attempts: number;
  createdAt: number;
  nextAttemptAt: number;
  leaseId: string | null;
  leaseUntil: number;
  lastStatus: number | null;
  lastError: string | null;
};
export type WebhookAttempt = {
  eventId: string;
  endpointId: string;
  attempt: number;
  attemptedAt: number;
  httpStatus: number | null;
  error: string | null;
};
/** Exact host allowlists are supplied by the operator; endpoint administrators cannot expand them. */
export function webhookUrl(raw: string, allowedHosts: readonly string[]): string {
  try {
    const url = new URL(raw);
    if (
      raw.length > 2048 ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.port && url.port !== "443") ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) ||
      !allowedHosts.includes(url.hostname) ||
      url.hostname.endsWith(".localhost") ||
      url.hostname.endsWith(".local")
    )
      throw new Error();
    return url.href;
  } catch {
    throw new ValidationError("invalid_webhook_url");
  }
}
