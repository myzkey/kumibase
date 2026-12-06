import type {
  IntegrationToken,
  WebhookEndpoint,
  WebhookDelivery,
  WebhookAttempt,
  TenantId,
} from "@kumibase/platform-domain";

export interface IntegrationRepository {
  tokens(tenant: TenantId): Promise<IntegrationToken[]>;
  token(tenant: TenantId, id: string): Promise<IntegrationToken | null>;
  addToken(tenant: TenantId, token: IntegrationToken): void;
  revokeToken(tenant: TenantId, id: string, at: number): void;
  consumeToken(tenant: TenantId, id: string, at: number): void;
  endpoints(tenant: TenantId): Promise<WebhookEndpoint[]>;
  endpoint(tenant: TenantId, id: string): Promise<WebhookEndpoint | null>;
  saveEndpoint(tenant: TenantId, endpoint: WebhookEndpoint, expectedVersion: number | null): void;
  deliveries(
    tenant: TenantId,
    endpointId: string,
    before: number | undefined,
    limit: number,
  ): Promise<WebhookDelivery[]>;
  delivery(tenant: TenantId, endpointId: string, eventId: string): Promise<WebhookDelivery | null>;
  due(tenant: TenantId, now: number, limit: number): Promise<WebhookDelivery[]>;
  claim(tenant: TenantId, delivery: WebhookDelivery, leaseId: string, now: number): void;
  abandon(tenant: TenantId, delivery: WebhookDelivery, now: number): void;
  finish(
    tenant: TenantId,
    delivery: WebhookDelivery,
    leaseId: string,
    result: { status: number | null; error: string | null; now: number },
  ): void;
  retry(tenant: TenantId, delivery: WebhookDelivery, endpointVersion: number, now: number): void;
  attempts(tenant: TenantId, endpointId: string, eventId: string): Promise<WebhookAttempt[]>;
}
export interface IntegrationCipher {
  encrypt(value: string, context: string): Promise<string>;
  decrypt(value: string, context: string): Promise<string>;
}
export interface WebhookSender {
  send(input: { url: string; body: string; headers: Record<string, string> }): Promise<number>;
}
