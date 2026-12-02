import { createRoute, z } from "@hono/zod-openapi";

import * as s from "./schemas.ts";

const sec = z.number().int().min(0).max(86400);
export const agreementConditions = z
  .strictObject({
    generalDailyOvertimeSeconds: sec,
    specialDailyOvertimeSeconds: sec.nullable(),
    employeeIds: s.id.array().min(1).max(500).nullable(),
    holidayWork: z
      .strictObject({
        maxDaysPerMonth: z.number().int().min(1).max(31),
        maxSecondsPerDay: z.number().int().min(1).max(86400),
        windows: z.strictObject({ start: sec, end: sec }).array().min(1).max(8),
      })
      .nullable(),
  })
  .openapi("AgreementConditions");
const record = z
  .strictObject({
    tenantId: s.id,
    agreementId: s.id,
    version: z.number().int().positive(),
    conditions: agreementConditions,
    reference: z.string(),
    reason: z.string(),
    recordedAt: s.instant,
    recordedBy: s.id,
  })
  .openapi("AgreementConditionsRecord");
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const ok = <T extends z.ZodType>(schema: T) => ({
  200: { description: "成功", ...json(schema) },
  ...Object.fromEntries(
    [400, 401, 403, 404, 409, 413, 429, 500].map((status) => [
      status,
      {
        description: "入力・権限・業務状態のエラー",
        content: { "application/problem+json": { schema: s.error } },
      },
    ]),
  ),
});
const common = {
  security: [{ session: [] }, { secureSession: [] }],
  request: {
    headers: z.object({ "x-kumibase-tenant": s.id.optional(), origin: z.string().optional() }),
    params: z.object({ id: s.id }),
  },
};
export const agreementConditionRoutes = {
  agreementConditionHistory: createRoute({
    ...common,
    method: "get",
    path: "/api/attendance/agreements/{id}/conditions",
    operationId: "agreementConditionHistory",
    summary: "36協定の日別・休日・対象者条件と設定履歴",
    responses: ok(z.strictObject({ agreementId: s.id, current: z.union([record, z.null()]), history: record.array() })),
  }),
  saveAgreementConditions: createRoute({
    ...common,
    method: "post",
    path: "/api/attendance/agreements/{id}/conditions",
    operationId: "saveAgreementConditions",
    summary: "36協定の条件を原本・理由・期待版付きで登録",
    request: {
      ...common.request,
      body: {
        required: true,
        ...json(
          z.strictObject({
            expectedVersion: z.number().int().positive().nullable(),
            conditions: agreementConditions,
            reference: z.string().min(1).max(1000),
            reason: z.string().min(1).max(1000),
          }),
        ),
      },
    },
    responses: ok(record),
  }),
};
