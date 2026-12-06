import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Attendance } from "@kumibase/attendance-application";
import type { Actor, Integrations, Platform } from "@kumibase/platform-application";
import { ForbiddenError, UnauthenticatedError, type IntegrationScope } from "@kumibase/platform-domain";

import { integrationRoutes as routes } from "../api/integration-contracts.ts";

export function mountIntegrationRoutes(
  app: OpenAPIHono,
  deps: {
    integrations: Integrations;
    platform: Platform;
    attendance: Attendance;
    actor(req: Request): Promise<Actor>;
    changed(tenantId: string): void;
  },
) {
  const { integrations: i, attendance: a } = deps;
  const owner = (request: Request) => deps.actor(request);
  const external = async (req: Request, scope: IntegrationScope) => {
    if (req.headers.has("cookie")) throw new ForbiddenError("integration_cookie_denied");
    const value = req.headers.get("authorization");
    if (!value?.startsWith("Bearer ")) throw new UnauthenticatedError("invalid_integration_token");
    return i.authenticate(value.slice(7), scope, req.headers.get("x-kumibase-tenant") ?? undefined);
  };
  app.use("/api/integrations*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.use("/api/external/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    // Reject missing machine credentials before route input validation, as for session-protected APIs.
    if (!c.req.header("authorization")?.startsWith("Bearer "))
      throw new UnauthenticatedError("invalid_integration_token");
    if (c.req.raw.headers.has("cookie")) throw new ForbiddenError("integration_cookie_denied");
    await next();
  });
  app.openapi(routes.integrationSettings, async (c) => c.json(await i.settings(await owner(c.req.raw)), 200));
  app.openapi(routes.issueIntegrationToken, async (c) => {
    const actor = await owner(c.req.raw);
    const result = await i.issueToken(actor, c.req.valid("json"));
    deps.changed(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(routes.revokeIntegrationToken, async (c) => {
    const actor = await owner(c.req.raw);
    const result = await i.revokeToken(actor, c.req.valid("param").id);
    deps.changed(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(routes.createWebhook, async (c) => {
    const actor = await owner(c.req.raw);
    const result = await i.saveWebhook(actor, c.req.valid("json"));
    deps.changed(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(routes.updateWebhook, async (c) => {
    const actor = await owner(c.req.raw);
    const result = await i.saveWebhook(actor, { ...c.req.valid("json"), id: c.req.valid("param").id });
    deps.changed(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(routes.webhookDeliveries, async (c) =>
    c.json(await i.deliveries(await owner(c.req.raw), c.req.valid("param").id, c.req.valid("query").offset), 200),
  );
  app.openapi(routes.webhookAttempts, async (c) =>
    c.json(await i.attempts(await owner(c.req.raw), c.req.valid("param").id, c.req.valid("param").eventId), 200),
  );
  app.openapi(routes.retryWebhook, async (c) => {
    const actor = await owner(c.req.raw);
    const result = await i.retry(actor, c.req.valid("param").id, c.req.valid("param").eventId);
    deps.changed(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(routes.externalEmployees, async (c) => {
    const actor = await external(c.req.raw, "employees:read"),
      rows = await deps.platform.employees.list(actor),
      q = c.req.valid("query");
    return c.json(
      {
        items: rows
          .slice(q.offset, q.offset + q.limit)
          .map(({ id, employeeCode, name }) => ({ id, employeeCode, name })),
        total: rows.length,
        nextOffset: q.offset + q.limit < rows.length ? q.offset + q.limit : null,
      },
      200,
    );
  });
  app.openapi(routes.externalContext, async (c) =>
    c.json(await a.context(await external(c.req.raw, "attendance:read"), c.req.valid("param").id), 200),
  );
  app.openapi(routes.externalMonthly, async (c) =>
    c.json(
      await a.monthly(await external(c.req.raw, "attendance:read"), {
        ...c.req.valid("query"),
        employeeId: c.req.valid("param").id,
      }),
      200,
    ),
  );
  app.openapi(routes.externalDaily, async (c) =>
    c.json(
      await a.daily(await external(c.req.raw, "attendance:read"), {
        ...c.req.valid("query"),
        employeeId: c.req.valid("param").id,
      }),
      200,
    ),
  );
  app.openapi(routes.externalForecast, async (c) =>
    c.json(
      await a.flexForecast.evaluate(await external(c.req.raw, "attendance:read"), {
        ...c.req.valid("query"),
        employeeId: c.req.valid("param").id,
      }),
      200,
    ),
  );
  app.openapi(routes.externalSimulate, async (c) =>
    c.json(
      await a.flexForecast.evaluate(await external(c.req.raw, "forecast:simulate"), {
        ...c.req.valid("query"),
        employeeId: c.req.valid("param").id,
        plans: c.req.valid("json").plans,
      }),
      200,
    ),
  );
  app.openapi(routes.externalSummary, async (c) =>
    c.json(
      await a.flexForecast.summary(await external(c.req.raw, "attendance:read"), {
        ...c.req.valid("query"),
        employeeId: c.req.valid("param").id,
      }),
      200,
    ),
  );
}
