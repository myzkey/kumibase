import { z } from "@hono/zod-openapi";
import { INTEGRATION_SCOPES, WEBHOOK_EVENTS } from "@kumibase/platform-domain";

import { id, instant } from "./schemas.ts";

const version = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const integrationScope = z.enum(INTEGRATION_SCOPES);
export const webhookEvent = z.enum(WEBHOOK_EVENTS);
export const integrationToken = z
  .strictObject({
    id,
    tenantId: id,
    ownerUserId: id,
    name: z.string(),
    scopes: integrationScope.array(),
    createdAt: instant,
    expiresAt: instant,
    revokedAt: instant.nullable(),
  })
  .openapi("IntegrationToken");
export const webhook = z
  .strictObject({
    id,
    tenantId: id,
    name: z.string(),
    url: z.string(),
    events: webhookEvent.array(),
    enabled: z.boolean(),
    version,
    createdAt: instant,
  })
  .openapi("WebhookEndpoint");
export const settings = z
  .strictObject({
    tokens: integrationToken.array(),
    webhooks: webhook.array(),
    allowedHosts: z.string().array(),
    webhooksEnabled: z.boolean(),
  })
  .openapi("IntegrationSettings");
export const tokenInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  scopes: integrationScope.array().min(1).max(3),
  expiresAt: instant,
});
export const webhookInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  url: z.string().max(2048),
  events: webhookEvent.array().min(1).max(WEBHOOK_EVENTS.length),
  enabled: z.boolean(),
  expectedVersion: version.nullable(),
  rotateSecret: z.boolean().optional(),
});
export const delivery = z
  .strictObject({
    tenantId: id,
    endpointId: id,
    eventId: id,
    eventType: webhookEvent,
    endpointVersion: version,
    status: z.enum(["pending", "inflight", "succeeded", "failed", "cancelled"]),
    attempts: z.number().int().nonnegative(),
    createdAt: instant,
    nextAttemptAt: instant,
    leaseUntil: instant,
    lastStatus: z.number().int().nullable(),
    lastError: z.string().nullable(),
  })
  .openapi("WebhookDelivery");
export const attempt = z
  .strictObject({
    eventId: id,
    endpointId: id,
    attempt: version,
    attemptedAt: instant,
    httpStatus: z.number().int().nullable(),
    error: z.string().nullable(),
  })
  .openapi("WebhookAttempt");
