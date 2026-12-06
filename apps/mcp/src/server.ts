import * as apiSchema from "@kumibase/api-contract/schemas";
import { McpServer, type CallToolResult, type ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";

import { KumibaseApi, type Fetch } from "./api-client.ts";
import { errorMessage, McpFailure, messages, type Language, type MessageKey } from "./messages.ts";
import { overview } from "./overview.ts";
import type { Session } from "./session.ts";

export function createMcpServer(
  getSession: () => Promise<Session>,
  language: Language,
  fetcher: Fetch = globalThis.fetch,
) {
  const text = messages[language];
  const server = new McpServer({ name: "kumibase", version: "0.0.1" }, { instructions: text.instructions });
  const employee = z.strictObject({ employeeId: apiSchema.id });
  const period = z.strictObject({ employeeId: apiSchema.id, workplaceId: apiSchema.id, month: apiSchema.month });
  const register = <S extends z.ZodObject>(
    name: string,
    title: MessageKey,
    description: MessageKey,
    input: S,
    action: (
      api: KumibaseApi,
      args: z.output<S>,
      signal: AbortSignal,
      identity: Awaited<ReturnType<KumibaseApi["identity"]>>,
    ) => Promise<unknown>,
    tenantWide = false,
  ) => {
    server.registerTool<z.ZodObject, z.ZodObject>(
      name,
      {
        title: text[title],
        description: text[description],
        inputSchema: input,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async (args: unknown, ctx: ServerContext): Promise<CallToolResult> => {
        try {
          const signal = ctx.mcpReq.signal;
          const api = new KumibaseApi(await getSession(), language, fetcher);
          const identity = await api.identity(signal);
          if (tenantWide && !identity.membership.roles.some((role) => ["admin", "hr", "advisor"].includes(role)))
            throw new McpFailure("forbidden", 403);
          const data = await action(api, input.parse(args), signal, identity);
          const structuredContent = { data };
          const output = JSON.stringify(structuredContent);
          if (Buffer.byteLength(output) > 768 * 1024) throw new McpFailure("response_too_large");
          return { content: [{ type: "text", text: output }], structuredContent };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: errorMessage(ctx.mcpReq.signal.aborted ? new McpFailure("cancelled") : error, language),
                }),
              },
            ],
          };
        }
      },
    );
  };
  register(
    "get_identity",
    "identity",
    "identity_description",
    z.strictObject({}),
    async (_api, _args, _signal, identity) => identity,
  );
  register(
    "list_employees",
    "employees",
    "employees_description",
    z.strictObject({
      offset: z.number().int().min(0).max(100000).default(0),
      limit: z.number().int().min(1).max(100).default(50),
    }),
    async (api, args, signal) => {
      const employees = await api.employees(signal);
      return {
        total: employees.length,
        offset: args.offset,
        nextOffset: args.offset + args.limit < employees.length ? args.offset + args.limit : null,
        items: employees
          .slice(args.offset, args.offset + args.limit)
          .map(({ id, employeeCode, name }) => ({ id, employeeCode, name })),
      };
    },
  );
  register("get_attendance_context", "context", "context_description", employee, (api, args, signal) =>
    api.context(args.employeeId, signal),
  );
  register("get_monthly_attendance", "monthly", "monthly_description", period, (api, args, signal) =>
    api.monthly(args.employeeId, args.workplaceId, args.month, signal),
  );
  register(
    "get_daily_attendance",
    "daily",
    "daily_description",
    z.strictObject({ employeeId: apiSchema.id, workplaceId: apiSchema.id, date: apiSchema.date }),
    (api, args, signal) => api.daily(args.employeeId, args.workplaceId, args.date, signal),
  );
  register("get_flex_forecast", "forecast", "forecast_description", period, (api, args, signal) =>
    api.forecast(args.employeeId, args.workplaceId, args.month, signal),
  );
  register(
    "simulate_flex_forecast",
    "simulate",
    "simulate_description",
    period.extend({
      plans: z.array(z.strictObject({ date: apiSchema.date, seconds: z.number().int().min(0).max(86400) })).max(31),
    }),
    (api, args, signal) => api.forecast(args.employeeId, args.workplaceId, args.month, signal, args.plans),
  );
  register(
    "list_forecast_summaries",
    "overview",
    "overview_description",
    z.strictObject({
      month: apiSchema.month,
      sort: z
        .enum(["overtime_desc", "overtime_asc", "shortage_desc", "shortage_asc", "employee_code", "employee_name"])
        .default("overtime_desc"),
      offset: z.number().int().min(0).max(100000).default(0),
      limit: z.number().int().min(1).max(50).default(20),
      employeeIds: z
        .array(apiSchema.id)
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length)
        .optional(),
    }),
    (api, args, signal) => overview(api, args, signal),
    true,
  );
  return server;
}
