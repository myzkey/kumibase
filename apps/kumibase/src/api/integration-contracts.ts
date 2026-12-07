import { createRoute, z } from "@hono/zod-openapi";
import * as i from "@kumibase/api-contract/integration-schemas";

import * as s from "./schemas.ts";

const json = <S extends z.ZodType>(schema: S) => ({ content: { "application/json": { schema } } });
const errors = Object.fromEntries(
  [400, 401, 403, 404, 409, 413, 429, 500].map((status) => [
    status,
    { description: "Error", content: { "application/problem+json": { schema: s.error } } },
  ]),
);
const response = <S extends z.ZodType>(schema: S) => ({ ...errors, 200: { description: "Success", ...json(schema) } });
const body = <S extends z.ZodType>(schema: S) => ({ required: true as const, ...json(schema) });
const session = [{ session: [] }, { secureSession: [] }];
const bearer = [{ integrationBearer: [] }];
const headers = z.object({ "x-kumibase-tenant": s.id.optional() });
const authHeaders = headers.extend({ authorization: z.string().max(300).optional() });
const params = z.object({ id: s.id });
const eventParams = params.extend({ eventId: s.id });
const dateQuery = z.object({ workplaceId: s.id, date: s.date });
const period = z.object({ workplaceId: s.id, month: s.month });
const page = z.object({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const external = "/api/external/v1";
const employeePath = external + "/attendance/employees/{id}";
const ok = z.strictObject({ ok: z.literal(true) });
export const integrationRoutes = {
  integrationSettings: createRoute({
    method: "get",
    path: "/api/integrations",
    operationId: "integrationSettings",
    security: session,
    request: { headers },
    responses: response(i.settings),
  }),
  issueIntegrationToken: createRoute({
    method: "post",
    path: "/api/integrations/tokens",
    operationId: "issueIntegrationToken",
    security: session,
    request: { headers, body: body(i.tokenInput) },
    responses: response(z.strictObject({ token: i.integrationToken, secret: z.string() })),
  }),
  revokeIntegrationToken: createRoute({
    method: "post",
    path: "/api/integrations/tokens/{id}/revoke",
    operationId: "revokeIntegrationToken",
    security: session,
    request: { headers, params },
    responses: response(ok),
  }),
  createWebhook: createRoute({
    method: "post",
    path: "/api/integrations/webhooks",
    operationId: "createWebhook",
    security: session,
    request: { headers, body: body(i.webhookInput) },
    responses: response(z.strictObject({ webhook: i.webhook, secret: z.string().nullable() })),
  }),
  updateWebhook: createRoute({
    method: "put",
    path: "/api/integrations/webhooks/{id}",
    operationId: "updateWebhook",
    security: session,
    request: { headers, params, body: body(i.webhookInput) },
    responses: response(z.strictObject({ webhook: i.webhook, secret: z.string().nullable() })),
  }),
  webhookDeliveries: createRoute({
    method: "get",
    path: "/api/integrations/webhooks/{id}/deliveries",
    operationId: "webhookDeliveries",
    security: session,
    request: { headers, params, query: z.object({ offset: page.shape.offset }) },
    responses: response(z.strictObject({ items: i.delivery.array(), nextOffset: z.number().int().nullable() })),
  }),
  webhookAttempts: createRoute({
    method: "get",
    path: "/api/integrations/webhooks/{id}/deliveries/{eventId}/attempts",
    operationId: "webhookAttempts",
    security: session,
    request: { headers, params: eventParams },
    responses: response(i.attempt.array()),
  }),
  retryWebhook: createRoute({
    method: "post",
    path: "/api/integrations/webhooks/{id}/deliveries/{eventId}/retry",
    operationId: "retryWebhook",
    security: session,
    request: { headers, params: eventParams },
    responses: response(ok),
  }),
  externalEmployees: createRoute({
    method: "get",
    path: external + "/employees",
    operationId: "externalEmployees",
    security: bearer,
    request: { headers: authHeaders, query: page },
    responses: response(
      z.strictObject({
        items: s.employee.pick({ id: true, employeeCode: true, name: true }).array(),
        total: z.number().int(),
        nextOffset: z.number().int().nullable(),
      }),
    ),
  }),
  externalContext: createRoute({
    method: "get",
    path: employeePath + "/context",
    operationId: "externalContext",
    security: bearer,
    request: { headers: authHeaders, params },
    responses: response(s.context),
  }),
  externalMonthly: createRoute({
    method: "get",
    path: employeePath + "/monthly",
    operationId: "externalMonthly",
    security: bearer,
    request: { headers: authHeaders, params, query: period },
    responses: response(s.monthly),
  }),
  externalDaily: createRoute({
    method: "get",
    path: employeePath + "/daily",
    operationId: "externalDaily",
    security: bearer,
    request: { headers: authHeaders, params, query: dateQuery },
    responses: response(s.daily),
  }),
  externalForecast: createRoute({
    method: "get",
    path: employeePath + "/flex-forecast",
    operationId: "externalForecast",
    security: bearer,
    request: { headers: authHeaders, params, query: period },
    responses: response(s.flexForecast),
  }),
  externalSimulate: createRoute({
    method: "post",
    path: employeePath + "/flex-forecast",
    operationId: "externalSimulate",
    security: bearer,
    request: {
      headers: authHeaders,
      params,
      query: period,
      body: body(
        z.strictObject({
          plans: z.array(z.strictObject({ date: s.date, seconds: z.number().int().min(0).max(86400) })).max(93),
        }),
      ),
    },
    responses: response(s.flexForecast),
  }),
  externalSummary: createRoute({
    method: "get",
    path: employeePath + "/forecast-summary",
    operationId: "externalSummary",
    security: bearer,
    request: { headers: authHeaders, params, query: z.object({ month: s.month }) },
    responses: response(s.flexForecastSummary),
  }),
};
