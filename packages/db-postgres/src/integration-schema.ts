import { sql } from "drizzle-orm";
import { pgTable, text, bigint, primaryKey, foreignKey, check, index } from "drizzle-orm/pg-core";

import { tenants, memberships } from "./platform-schema.ts";
export const integrationTokens = pgTable(
  "integration_tokens",
  {
    tenantId: text("tenant_id").notNull(),
    id: text("id").notNull(),
    ownerUserId: text("owner_user_id").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    scopes: text("scopes").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    requestCount: bigint("request_count", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.ownerUserId], foreignColumns: [memberships.tenantId, memberships.userId] }),
    check("integration_tokens_valid_0", sql`(length(name) BETWEEN 1 AND 100) IS TRUE`),
    check("integration_tokens_valid_1", sql`(length(token_hash)=64) IS TRUE`),
    check(
      "integration_tokens_valid_2",
      sql`(created_at>=0 AND expires_at>created_at AND expires_at<=created_at+31536000) IS TRUE`,
    ),
    check("integration_tokens_valid_3", sql`(revoked_at IS NULL OR revoked_at>=created_at) IS TRUE`),
    check("integration_tokens_valid_4", sql`(window_start>=0 AND request_count BETWEEN 0 AND 60) IS TRUE`),
    check("integration_tokens_valid_5", sql`(jsonb_typeof(scopes::jsonb)='array' AND length(scopes)<=4096) IS TRUE`),
  ],
);
export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    tenantId: text("tenant_id").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    events: text("events").notNull(),
    secretCipher: text("secret_cipher").notNull(),
    enabled: bigint("enabled", { mode: "number" }).notNull(),
    version: bigint("version", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    check("webhook_endpoints_valid_0", sql`(length(name) BETWEEN 1 AND 100) IS TRUE`),
    check("webhook_endpoints_valid_1", sql`(length(url) BETWEEN 10 AND 2048) IS TRUE`),
    check("webhook_endpoints_valid_2", sql`(length(secret_cipher) BETWEEN 1 AND 4096) IS TRUE`),
    check("webhook_endpoints_valid_3", sql`(enabled IN (0,1)) IS TRUE`),
    check("webhook_endpoints_valid_4", sql`(version>=1 AND created_at>=0) IS TRUE`),
    check("webhook_endpoints_valid_5", sql`(jsonb_typeof(events::jsonb)='array' AND length(events)<=4096) IS TRUE`),
  ],
);
export const webhookSubscriptions = pgTable(
  "webhook_subscriptions",
  {
    tenantId: text("tenant_id").notNull(),
    endpointId: text("endpoint_id").notNull(),
    eventType: text("event_type").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.endpointId, t.eventType] }),
    foreignKey({
      columns: [t.tenantId, t.endpointId],
      foreignColumns: [webhookEndpoints.tenantId, webhookEndpoints.id],
    }),
    check(
      "webhook_subscriptions_valid_0",
      sql`(event_type IN ('employee.register','employee.rename','employee.retire','punch.record','punch.correct','punch.void','request.submit','request.approve','request.reject','request.withdraw','closing.close','closing.reopen')) IS TRUE`,
    ),
  ],
);
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    tenantId: text("tenant_id").notNull(),
    endpointId: text("endpoint_id").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: text("payload").notNull(),
    endpointVersion: bigint("endpoint_version", { mode: "number" }).notNull(),
    status: text("status").notNull(),
    attempts: bigint("attempts", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    nextAttemptAt: bigint("next_attempt_at", { mode: "number" }).notNull(),
    leaseId: text("lease_id"),
    leaseUntil: bigint("lease_until", { mode: "number" }).notNull(),
    lastStatus: bigint("last_status", { mode: "number" }),
    lastError: text("last_error"),
  },
  (t) => [
    index("webhook_deliveries_due").on(t.tenantId, t.status, t.nextAttemptAt, t.leaseUntil),
    primaryKey({ columns: [t.tenantId, t.endpointId, t.eventId] }),
    foreignKey({
      columns: [t.tenantId, t.endpointId],
      foreignColumns: [webhookEndpoints.tenantId, webhookEndpoints.id],
    }),
    check(
      "webhook_deliveries_valid_0",
      sql`(status IN ('pending','inflight','succeeded','failed','cancelled')) IS TRUE`,
    ),
    check("webhook_deliveries_valid_1", sql`(attempts BETWEEN 0 AND 20) IS TRUE`),
    check("webhook_deliveries_valid_2", sql`(endpoint_version>=1) IS TRUE`),
    check("webhook_deliveries_valid_3", sql`(created_at>=0 AND next_attempt_at>=0 AND lease_until>=0) IS TRUE`),
    check("webhook_deliveries_valid_4", sql`(last_status IS NULL OR last_status BETWEEN 100 AND 599) IS TRUE`),
    check(
      "webhook_deliveries_valid_5",
      sql`(event_type IN ('employee.register','employee.rename','employee.retire','punch.record','punch.correct','punch.void','request.submit','request.approve','request.reject','request.withdraw','closing.close','closing.reopen')) IS TRUE`,
    ),
    check("webhook_deliveries_valid_6", sql`(jsonb_typeof(payload::jsonb)='object' AND length(payload)<=4096) IS TRUE`),
  ],
);
export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    tenantId: text("tenant_id").notNull(),
    endpointId: text("endpoint_id").notNull(),
    eventId: text("event_id").notNull(),
    attempt: bigint("attempt", { mode: "number" }).notNull(),
    attemptedAt: bigint("attempted_at", { mode: "number" }).notNull(),
    httpStatus: bigint("http_status", { mode: "number" }),
    error: text("error"),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.endpointId, t.eventId, t.attempt] }),
    foreignKey({
      columns: [t.tenantId, t.endpointId, t.eventId],
      foreignColumns: [webhookDeliveries.tenantId, webhookDeliveries.endpointId, webhookDeliveries.eventId],
    }),
    check("webhook_attempts_valid_0", sql`(attempt BETWEEN 1 AND 20) IS TRUE`),
    check("webhook_attempts_valid_1", sql`(attempted_at>=0) IS TRUE`),
    check("webhook_attempts_valid_2", sql`(http_status IS NULL OR http_status BETWEEN 100 AND 599) IS TRUE`),
  ],
);
