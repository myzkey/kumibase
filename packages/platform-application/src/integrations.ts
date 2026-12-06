import {
  DomainError,
  AuditAction,
  AuditData,
  AuditSubject,
  Timestamp,
  TenantId,
  TokenHash,
  randomBase64Url,
  requireUuid,
  sha256Hex,
  ValidationError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ConflictError,
  INTEGRATION_SCOPES,
  WEBHOOK_EVENTS,
  webhookUrl,
  type IntegrationScope,
  type WebhookEndpoint,
} from "@kumibase/platform-domain";

import type { IntegrationCipher, WebhookSender } from "./integration-ports.ts";
import type { Actor } from "./platform.ts";
import type { Clock, UnitOfWork, UnitOfWorkFactory, TokenHashVerifier } from "./ports.ts";

export class IntegrationRateLimitError extends DomainError {
  override name = "IntegrationRateLimitError";
  constructor() {
    super("integration_rate_limited");
  }
}
export type IntegrationDeps = {
  uow: UnitOfWorkFactory;
  clock: Clock;
  tokenHashes: TokenHashVerifier;
  allowedHosts: readonly string[];
  cipher?: IntegrationCipher | undefined;
  sender: WebhookSender;
  resolveOwner(userId: string, tenantId: string): Promise<Actor>;
};
const named = (name: string) => {
  if (
    !name.trim() ||
    name.trim().length > 100 ||
    Array.from(name).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    throw new ValidationError("invalid_integration_name");
  return name.trim();
};
function subset<T extends string>(input: readonly string[], allowed: readonly T[]): T[] {
  const result = allowed.filter((value) => input.includes(value));
  if (!result.length || result.length !== input.length) throw new ValidationError("invalid_integration_selection");
  return result;
}
export const publicToken = ({
  tokenHash: _hash,
  ...rest
}: Awaited<ReturnType<UnitOfWork["integrations"]["tokens"]>>[number]) => rest;
export const publicEndpoint = ({ secretCipher: _secret, ...rest }: WebhookEndpoint) => rest;
const cipherContext = (tenant: string, id: string) => `kumibase:webhook:${tenant}:${id}`;
export async function signWebhook(secret: string, timestamp: number, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`)));
  return `t=${timestamp},v1=${Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
export function createIntegrations(deps: IntegrationDeps) {
  const now = () => deps.clock.now();
  const admin = (actor: Actor) => {
    actor.membership.authorize("tenant.manage");
    return actor.membership.tenantId;
  };
  const audit = (tx: UnitOfWork, actor: Actor, action: string, subject: string) =>
    tx.audit.append({
      tenantId: actor.membership.tenantId,
      actorUserId: actor.userId,
      occurredAt: Timestamp.of(now()),
      action: AuditAction.of(action),
      subject: AuditSubject.of(subject),
      data: AuditData.of({}),
    });
  const findEndpoint = async (tx: UnitOfWork, t: TenantId, id: string) => {
    const endpoint = await tx.integrations.endpoint(t, requireUuid(id, "webhook_id"));
    if (!endpoint) throw new NotFoundError("webhook_not_found");
    return endpoint;
  };
  return {
    async settings(actor: Actor) {
      const tenant = admin(actor),
        tx = deps.uow.begin();
      const [tokens, endpoints] = await Promise.all([
        tx.integrations.tokens(tenant),
        tx.integrations.endpoints(tenant),
      ]);
      return {
        tokens: tokens.map(publicToken),
        webhooks: endpoints.map(publicEndpoint),
        allowedHosts: [...deps.allowedHosts],
        webhooksEnabled: Boolean(deps.cipher && deps.allowedHosts.length),
      };
    },
    async issueToken(actor: Actor, input: { name: string; scopes: string[]; expiresAt: number }) {
      const tenant = admin(actor),
        tx = deps.uow.begin(),
        at = now();
      if (!Number.isSafeInteger(input.expiresAt) || input.expiresAt <= at || input.expiresAt > at + 365 * 86400)
        throw new ValidationError("invalid_integration_expiry");
      const tokens = await tx.integrations.tokens(tenant);
      if (tokens.filter((token) => !token.revokedAt && token.expiresAt > at).length >= 25)
        throw new ValidationError("integration_limit_reached");
      const id = crypto.randomUUID(),
        secret = `kb_${tenant.value}_${id}_${randomBase64Url()}`;
      const record = {
        id,
        tenantId: tenant.value,
        ownerUserId: actor.userId.value,
        name: named(input.name),
        scopes: subset(input.scopes, INTEGRATION_SCOPES),
        tokenHash: await sha256Hex(secret),
        createdAt: at,
        expiresAt: input.expiresAt,
        revokedAt: null,
      };
      tx.integrations.addToken(tenant, record);
      audit(tx, actor, "integration.token_issue", `integration:${id}`);
      await tx.commit();
      return { token: publicToken(record), secret };
    },
    async revokeToken(actor: Actor, id: string) {
      const t = admin(actor),
        tx = deps.uow.begin(),
        record = await tx.integrations.token(t, requireUuid(id, "integration_id"));
      if (!record) throw new NotFoundError("integration_not_found");
      if (!record.revokedAt) {
        tx.integrations.revokeToken(t, id, now());
        audit(tx, actor, "integration.token_revoke", `integration:${id}`);
        await tx.commit();
      }
      return { ok: true as const };
    },
    async authenticate(raw: string, scope: IntegrationScope, requestedTenant?: string) {
      const parts =
        /^kb_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_([A-Za-z0-9_-]{43})$/.exec(
          raw,
        );
      if (!parts) throw new UnauthenticatedError("invalid_integration_token");
      const tenant = TenantId.of(parts[1]!),
        id = requireUuid(parts[2]!, "integration_id"),
        tx = deps.uow.begin();
      const record = await tx.integrations.token(tenant, id);
      const hash = TokenHash.of(await sha256Hex(raw));
      if (
        !record ||
        !deps.tokenHashes.matches(TokenHash.of(record.tokenHash), hash) ||
        record.revokedAt !== null ||
        record.expiresAt <= now()
      )
        throw new UnauthenticatedError("invalid_integration_token");
      if ((requestedTenant && requestedTenant !== tenant.value) || !record.scopes.includes(scope))
        throw new ForbiddenError("integration_scope_denied");
      const actor = await deps.resolveOwner(record.ownerUserId, tenant.value);
      admin(actor); // Suspending or demoting the issuing administrator immediately removes delegated access.
      tx.integrations.consumeToken(tenant, id, now());
      try {
        await tx.commit();
      } catch (error) {
        if (error instanceof ConflictError) throw new IntegrationRateLimitError();
        throw error;
      }
      return actor;
    },
    async saveWebhook(
      actor: Actor,
      input: {
        id?: string | undefined;
        name: string;
        url: string;
        events: string[];
        enabled: boolean;
        expectedVersion: number | null;
        rotateSecret?: boolean | undefined;
      },
    ) {
      const t = admin(actor),
        tx = deps.uow.begin();
      if (!deps.cipher || !deps.allowedHosts.length) throw new ValidationError("webhook_not_configured");
      const current = input.id ? await findEndpoint(tx, t, input.id) : null;
      if ((current?.version ?? null) !== input.expectedVersion) throw new ConflictError("conflict");
      if (!current && (await tx.integrations.endpoints(t)).length >= 20)
        throw new ValidationError("integration_limit_reached");
      const id = current?.id ?? crypto.randomUUID(),
        secret = !current || input.rotateSecret ? `kbwh_${randomBase64Url()}` : null;
      const endpoint: WebhookEndpoint = {
        id,
        tenantId: t.value,
        name: named(input.name),
        url: webhookUrl(input.url, deps.allowedHosts),
        events: subset(input.events, WEBHOOK_EVENTS),
        enabled: input.enabled,
        version: (current?.version ?? 0) + 1,
        createdAt: current?.createdAt ?? now(),
        secretCipher: secret ? await deps.cipher.encrypt(secret, cipherContext(t.value, id)) : current!.secretCipher,
      };
      tx.integrations.saveEndpoint(t, endpoint, current?.version ?? null);
      audit(tx, actor, "integration.webhook_save", `webhook:${id}`);
      await tx.commit();
      return { webhook: publicEndpoint(endpoint), secret };
    },
    async deliveries(actor: Actor, id: string, offset = 0) {
      const t = admin(actor),
        tx = deps.uow.begin();
      await findEndpoint(tx, t, id);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new ValidationError("invalid_request");
      const rows = await tx.integrations.deliveries(t, id, offset, 51);
      return {
        items: rows.slice(0, 50).map(({ payload: _payload, leaseId: _lease, ...rest }) => rest),
        nextOffset: rows.length > 50 ? offset + 50 : null,
      };
    },
    async attempts(actor: Actor, id: string, eventId: string) {
      const t = admin(actor),
        tx = deps.uow.begin();
      await findEndpoint(tx, t, id);
      requireUuid(eventId, "event_id");
      const [history, delivery] = await Promise.all([
        tx.integrations.attempts(t, id, eventId),
        tx.integrations.delivery(t, id, eventId),
      ]);
      for (const attempt of history) {
        if (attempt.error === "in_progress" && delivery && delivery.leaseUntil <= now())
          attempt.error = "delivery_interrupted";
      }
      return history;
    },
    async retry(actor: Actor, id: string, eventId: string) {
      const t = admin(actor),
        tx = deps.uow.begin(),
        endpoint = await findEndpoint(tx, t, id);
      if (!endpoint.enabled) throw new ValidationError("webhook_disabled");
      const delivery = await tx.integrations.delivery(t, id, requireUuid(eventId, "event_id"));
      if (!delivery) throw new NotFoundError("webhook_delivery_not_found");
      if (delivery.attempts >= 20 || (delivery.status === "inflight" && delivery.leaseUntil > now()))
        throw new ConflictError("conflict");
      tx.integrations.retry(t, delivery, endpoint.version, now());
      audit(tx, actor, "integration.webhook_retry", `webhook:${id}`);
      await tx.commit();
      return { ok: true as const };
    },
    async dispatch(limit = 10, tenantId?: string) {
      if (!deps.cipher || !deps.allowedHosts.length) return;
      let remaining = limit;
      const single = tenantId ? await deps.uow.begin().tenants.findById(TenantId.of(tenantId)) : null;
      const tenants = tenantId ? (single ? [single] : []) : await deps.uow.begin().tenants.listAll();
      const start = tenants.length ? Math.floor(now() / 60) % tenants.length : 0;
      for (let index = 0; index < tenants.length; index++) {
        const tenant = tenants[(start + index) % tenants.length]!;
        if (remaining <= 0) break;
        const rows = await deps.uow.begin().integrations.due(tenant.id, now(), Math.min(remaining, 2));
        for (const row of rows) {
          remaining--;
          if (row.status === "inflight" && row.attempts >= 5) {
            const expired = deps.uow.begin();
            expired.integrations.abandon(tenant.id, row, now());
            try {
              await expired.commit();
            } catch (error) {
              if (!(error instanceof ConflictError)) throw error;
            }
            continue;
          }
          const lease = crypto.randomUUID(),
            claim = deps.uow.begin();
          claim.integrations.claim(tenant.id, row, lease, now());
          try {
            await claim.commit();
          } catch (error) {
            if (error instanceof ConflictError) continue;
            throw error;
          }
          let status: number | null = null,
            error: string | null = null;
          try {
            const endpoint = await deps.uow.begin().integrations.endpoint(tenant.id, row.endpointId);
            if (!endpoint?.enabled || endpoint.version !== row.endpointVersion) error = "endpoint_changed";
            else {
              const url = webhookUrl(endpoint.url, deps.allowedHosts),
                timestamp = now();
              const secret = await deps.cipher.decrypt(
                endpoint.secretCipher,
                cipherContext(tenant.id.value, endpoint.id),
              );
              status = await deps.sender.send({
                url,
                body: row.payload,
                headers: {
                  "content-type": "application/json",
                  "x-kumibase-event-id": row.eventId,
                  "x-kumibase-signature": await signWebhook(secret, timestamp, row.payload),
                },
              });
              if (status < 200 || status >= 300) error = "http_error";
            }
          } catch {
            error = "network_error";
          }
          const finished = deps.uow.begin();
          finished.integrations.finish(tenant.id, row, lease, { status, error, now: now() });
          try {
            await finished.commit();
          } catch (caught) {
            if (!(caught instanceof ConflictError)) throw caught;
          }
        }
      }
    },
  };
}
export type Integrations = ReturnType<typeof createIntegrations>;
