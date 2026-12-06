import type { IntegrationRepository } from "@kumibase/platform-application";
import {
  INTEGRATION_SCOPES,
  WEBHOOK_EVENTS,
  type IntegrationToken,
  type WebhookEndpoint,
  type WebhookDelivery,
  type NewAuditRecord,
} from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import type { RepositoryContext } from "./repository-context.ts";
import { read } from "./repository-context.ts";
import { str, num, numOrNull, strOrNull, stringArray } from "./row.ts";

function known<T extends string>(values: readonly T[], value: string): T {
  const found = values.find((candidate) => candidate === value);
  if (!found) throw new Error("invalid_integration_record");
  return found;
}
const token = (r: Row): IntegrationToken => ({
  id: str(r, "id"),
  tenantId: str(r, "tenant_id"),
  ownerUserId: str(r, "owner_user_id"),
  name: str(r, "name"),
  tokenHash: str(r, "token_hash"),
  scopes: stringArray(r, "scopes").map((scope) => known(INTEGRATION_SCOPES, scope)),
  createdAt: num(r, "created_at"),
  expiresAt: num(r, "expires_at"),
  revokedAt: numOrNull(r, "revoked_at"),
});
const endpoint = (r: Row): WebhookEndpoint => ({
  id: str(r, "id"),
  tenantId: str(r, "tenant_id"),
  name: str(r, "name"),
  url: str(r, "url"),
  events: stringArray(r, "events").map((event) => known(WEBHOOK_EVENTS, event)),
  secretCipher: str(r, "secret_cipher"),
  enabled: num(r, "enabled") === 1,
  version: num(r, "version"),
  createdAt: num(r, "created_at"),
});
const delivery = (r: Row): WebhookDelivery => ({
  tenantId: str(r, "tenant_id"),
  endpointId: str(r, "endpoint_id"),
  eventId: str(r, "event_id"),
  eventType: known(WEBHOOK_EVENTS, str(r, "event_type")),
  payload: str(r, "payload"),
  endpointVersion: num(r, "endpoint_version"),
  status: known(["pending", "inflight", "succeeded", "failed", "cancelled"] as const, str(r, "status")),
  attempts: num(r, "attempts"),
  createdAt: num(r, "created_at"),
  nextAttemptAt: num(r, "next_attempt_at"),
  leaseId: strOrNull(r, "lease_id"),
  leaseUntil: num(r, "lease_until"),
  lastStatus: numOrNull(r, "last_status"),
  lastError: strOrNull(r, "last_error"),
});
export function integrationRepository(c: RepositoryContext): IntegrationRepository {
  return {
    async tokens(t) {
      return (
        await read(
          c,
          t,
          "SELECT * FROM integration_tokens WHERE tenant_id=? ORDER BY CASE WHEN revoked_at IS NULL THEN 0 ELSE 1 END,expires_at DESC,id LIMIT 100",
          [],
        )
      ).map(token);
    },
    async token(t, id) {
      const [r] = await read(c, t, "SELECT * FROM integration_tokens WHERE tenant_id=? AND id=?", [id]);
      return r ? token(r) : null;
    },
    addToken(t, v) {
      c.stage(t, "UPDATE data_revisions SET version=version WHERE tenant_id=?", [t.value], 1);
      c.stage(
        t,
        "INSERT INTO integration_tokens (tenant_id,id,owner_user_id,name,token_hash,scopes,created_at,expires_at,revoked_at,window_start,request_count) SELECT ?,?,?,?,?,?,?,?,NULL,0,0 WHERE (SELECT COUNT(*) FROM integration_tokens WHERE tenant_id=? AND revoked_at IS NULL AND expires_at>?)<25",
        [
          t.value,
          v.id,
          v.ownerUserId,
          v.name,
          v.tokenHash,
          JSON.stringify(v.scopes),
          v.createdAt,
          v.expiresAt,
          t.value,
          v.createdAt,
        ],
        1,
      );
    },
    revokeToken(t, id, at) {
      c.stage(
        t,
        "UPDATE integration_tokens SET revoked_at=? WHERE tenant_id=? AND id=? AND revoked_at IS NULL",
        [at, t.value, id],
        1,
      );
    },
    consumeToken(t, id, at) {
      const window = Math.floor(at / 60);
      c.stage(
        t,
        "UPDATE integration_tokens SET request_count=CASE WHEN window_start=? THEN request_count+1 ELSE 1 END,window_start=? WHERE tenant_id=? AND id=? AND revoked_at IS NULL AND expires_at>? AND (window_start<>? OR request_count<60)",
        [window, window, t.value, id, at, window],
        1,
      );
    },
    async endpoints(t) {
      return (
        await read(c, t, "SELECT * FROM webhook_endpoints WHERE tenant_id=? ORDER BY created_at DESC,id LIMIT 50", [])
      ).map(endpoint);
    },
    async endpoint(t, id) {
      const [r] = await read(c, t, "SELECT * FROM webhook_endpoints WHERE tenant_id=? AND id=?", [id]);
      return r ? endpoint(r) : null;
    },
    saveEndpoint(t, v, expected) {
      if (expected === null) {
        c.stage(t, "UPDATE data_revisions SET version=version WHERE tenant_id=?", [t.value], 1);
        c.stage(
          t,
          "INSERT INTO webhook_endpoints (tenant_id,id,name,url,events,secret_cipher,enabled,version,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM webhook_endpoints WHERE tenant_id=?)<20",
          [
            t.value,
            v.id,
            v.name,
            v.url,
            JSON.stringify(v.events),
            v.secretCipher,
            v.enabled ? 1 : 0,
            v.version,
            v.createdAt,
            t.value,
          ],
          1,
        );
      } else
        c.stage(
          t,
          "UPDATE webhook_endpoints SET name=?,url=?,events=?,secret_cipher=?,enabled=?,version=? WHERE tenant_id=? AND id=? AND version=?",
          [
            v.name,
            v.url,
            JSON.stringify(v.events),
            v.secretCipher,
            v.enabled ? 1 : 0,
            v.version,
            t.value,
            v.id,
            expected,
          ],
          1,
        );
      c.stage(t, "DELETE FROM webhook_subscriptions WHERE tenant_id=? AND endpoint_id=?", [t.value, v.id]);
      for (const event of v.events)
        c.stage(t, "INSERT INTO webhook_subscriptions (tenant_id,endpoint_id,event_type) VALUES (?,?,?)", [
          t.value,
          v.id,
          event,
        ]);
    },
    async deliveries(t, id, offset, limit) {
      return (
        await read(
          c,
          t,
          "SELECT * FROM webhook_deliveries WHERE tenant_id=? AND endpoint_id=? ORDER BY created_at DESC,event_id DESC LIMIT ? OFFSET ?",
          [id, limit, offset ?? 0],
        )
      ).map(delivery);
    },
    async delivery(t, id, event) {
      const [r] = await read(
        c,
        t,
        "SELECT * FROM webhook_deliveries WHERE tenant_id=? AND endpoint_id=? AND event_id=?",
        [id, event],
      );
      return r ? delivery(r) : null;
    },
    async due(t, now, limit) {
      return (
        await read(
          c,
          t,
          "SELECT * FROM webhook_deliveries WHERE tenant_id=? AND ((status='pending' AND next_attempt_at<=?) OR (status='inflight' AND lease_until<=?)) ORDER BY next_attempt_at,event_id LIMIT ?",
          [now, now, limit],
        )
      ).map(delivery);
    },
    claim(t, d, lease, now) {
      c.stage(
        t,
        "UPDATE webhook_deliveries SET status='inflight',lease_id=?,lease_until=?,attempts=attempts+1 WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND attempts=? AND ((status='pending' AND next_attempt_at<=?) OR (status='inflight' AND lease_until<=?))",
        [lease, now + 60, t.value, d.endpointId, d.eventId, d.attempts, now, now],
        1,
      );
      c.stage(
        t,
        "UPDATE webhook_attempts SET error='delivery_interrupted' WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND error='in_progress'",
        [t.value, d.endpointId, d.eventId],
      );
      c.stage(
        t,
        "INSERT INTO webhook_attempts (tenant_id,endpoint_id,event_id,attempt,attempted_at,http_status,error) VALUES (?,?,?,?,?,NULL,'in_progress')",
        [t.value, d.endpointId, d.eventId, d.attempts + 1, now],
      );
    },
    abandon(t, d, now) {
      c.stage(
        t,
        "UPDATE webhook_deliveries SET status='failed',last_error='delivery_interrupted',lease_id=NULL,lease_until=0 WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND attempts=? AND status='inflight' AND lease_until<=?",
        [t.value, d.endpointId, d.eventId, d.attempts, now],
        1,
      );
      c.stage(
        t,
        "UPDATE webhook_attempts SET error='delivery_interrupted' WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND error='in_progress'",
        [t.value, d.endpointId, d.eventId],
      );
    },
    finish(t, d, lease, result) {
      const success = result.status !== null && result.status >= 200 && result.status < 300;
      const state = success
        ? "succeeded"
        : result.error === "endpoint_changed"
          ? "cancelled"
          : d.attempts + 1 >= 5
            ? "failed"
            : "pending";
      c.stage(
        t,
        "UPDATE webhook_deliveries SET status=?,last_status=?,last_error=?,next_attempt_at=?,lease_id=NULL,lease_until=0 WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND lease_id=? AND status='inflight'",
        [
          state,
          result.status,
          result.error,
          result.now + Math.min(3600, 30 * 2 ** Math.min(d.attempts, 8)),
          t.value,
          d.endpointId,
          d.eventId,
          lease,
        ],
        1,
      );
      c.stage(
        t,
        "UPDATE webhook_attempts SET http_status=?,error=? WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND attempt=?",
        [result.status, result.error, t.value, d.endpointId, d.eventId, d.attempts + 1],
        1,
      );
    },
    retry(t, d, version, now) {
      c.stage(
        t,
        "UPDATE webhook_deliveries SET status='pending',endpoint_version=?,next_attempt_at=?,last_error=NULL,lease_id=NULL,lease_until=0 WHERE tenant_id=? AND endpoint_id=? AND event_id=? AND attempts=? AND (status<>'inflight' OR lease_until<=?)",
        [version, now, t.value, d.endpointId, d.eventId, d.attempts, now],
        1,
      );
    },
    async attempts(t, id, event) {
      return (
        await read(
          c,
          t,
          "SELECT * FROM webhook_attempts WHERE tenant_id=? AND endpoint_id=? AND event_id=? ORDER BY attempt",
          [id, event],
        )
      ).map((r) => ({
        endpointId: id,
        eventId: event,
        attempt: num(r, "attempt"),
        attemptedAt: num(r, "attempted_at"),
        httpStatus: numOrNull(r, "http_status"),
        error: strOrNull(r, "error"),
      }));
    },
  };
}
/** The notification and the business write share a commit; failed/rolled-back writes never publish events. */
export function stageWebhookEvents(c: RepositoryContext, record: NewAuditRecord): void {
  const type = WEBHOOK_EVENTS.find((candidate) => candidate === record.action.value);
  if (!type) return;
  const eventId = crypto.randomUUID();
  const payload = JSON.stringify({
    id: eventId,
    type,
    apiVersion: "v1",
    tenantId: record.tenantId.value,
    occurredAt: record.occurredAt.value,
    subject: record.subject.value,
  });
  c.stage(
    record.tenantId,
    `INSERT INTO webhook_deliveries (tenant_id,endpoint_id,event_id,event_type,payload,endpoint_version,status,attempts,created_at,next_attempt_at,lease_until)
    SELECT e.tenant_id,e.id,?,?,?,e.version,'pending',0,?,?,0 FROM webhook_endpoints e JOIN webhook_subscriptions s ON s.tenant_id=e.tenant_id AND s.endpoint_id=e.id
    WHERE e.tenant_id=? AND e.enabled=1 AND s.event_type=?`,
    [eventId, type, payload, record.occurredAt.value, record.occurredAt.value, record.tenantId.value, type],
  );
  // endpoint_version must be captured in SQL, not by a separate pre-commit read.
}
