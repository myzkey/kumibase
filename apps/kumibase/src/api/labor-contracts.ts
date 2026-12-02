import { createRoute, z } from "@hono/zod-openapi";

import * as s from "./schemas.ts";
const security = [{ session: [] }, { secureSession: [] }],
  headers = z.object({ "x-kumibase-tenant": s.id.optional(), origin: z.string().optional() }),
  params = z.object({ id: s.id });
const json = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ required: true as const, ...json(schema) });
const ok = <T extends z.ZodType>(schema: T) => ({
  200: { description: "成功", ...json(schema) },
  ...Object.fromEntries(
    [400, 401, 403, 404, 409, 413, 429, 500].map((code) => [
      code,
      { description: "業務・認証・入力エラー", content: { "application/problem+json": { schema: s.error } } },
    ]),
  ),
});
const key = z.string().min(1).max(128),
  reference = z.string().min(1).max(500),
  kind = z.enum(["worker_register", "attendance", "requests", "leave"]);
const entry = z.strictObject({ kind, lastEntry: s.date.nullable(), paymentDue: s.date.nullable(), reference });
const record = z.strictObject({
  recordId: s.id,
  employeeId: s.id,
  recordedAt: s.instant,
  recordedBy: s.id,
  data: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("delivery"),
      documentReference: reference,
      documentHash: z.string(),
      deliveredOn: s.date,
      method: z.enum(["paper", "electronic"]),
      electronicWishReference: z.string().nullable(),
      printable: z.boolean(),
    }),
    z.strictObject({
      kind: z.literal("receipt"),
      deliveryId: s.id,
      receivedOn: s.date,
      acknowledgmentKind: z.enum(["employee_self", "paper_operator_report"]),
      reference,
    }),
    z.strictObject({
      kind: z.literal("inventory"),
      entries: entry.array(),
      verification: z.literal("operator_report"),
    }),
    z.strictObject({ kind: z.literal("hold"), reason: reference, reference }),
    z.strictObject({ kind: z.literal("release"), holdId: s.id, reason: reference, reference }),
  ]),
});
const scope = z.strictObject({
  workplaceId: s.id,
  confirmed: z.boolean(),
  confirmedAt: s.instant.nullable(),
  confirmedBy: s.id.nullable(),
  reference: z.string().nullable(),
});
export const laborRoutes = {
  workplaceSupportedScope: createRoute({
    security,
    method: "get",
    path: "/api/workplaces/{id}/supported-scope",
    operationId: "workplaceSupportedScope",
    summary: "初期対応範囲の確認状態",
    request: { headers, params },
    responses: ok(scope),
  }),
  recordSupportedScope: createRoute({
    security,
    method: "post",
    path: "/api/workplaces/{id}/supported-scope",
    operationId: "recordSupportedScope",
    summary: "担当者が業種・対象者・他社雇用等の対応範囲を確認・取消し",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          conditions: z.strictObject({
            generalIndustry: z.boolean(),
            ordinaryWorkers: z.boolean(),
            noOtherEmployerHours: z.boolean(),
            weeklyHoliday: z.boolean(),
            hireDateLeave: z.boolean(),
          }),
          reference,
          revoke: z.boolean().optional(),
          idempotencyKey: key,
        }),
      ),
    },
    responses: ok(scope),
  }),
  laborDisclosures: createRoute({
    security,
    method: "get",
    path: "/api/employees/{id}/labor-disclosures",
    operationId: "laborDisclosures",
    summary: "労働条件通知書の外部交付・受領の記録",
    request: { headers, params },
    responses: ok(record.array()),
  }),
  laborNoticeTemplate: createRoute({
    security,
    method: "get",
    path: "/api/employees/{id}/labor-notice-template",
    operationId: "laborNoticeTemplate",
    summary: "担当者が作成確認する労働条件通知書ひな形",
    request: {
      headers,
      params,
      query: z.object({ fixedTerm: z.enum(["true", "false"]), partTime: z.enum(["true", "false"]) }),
    },
    responses: ok(
      z.strictObject({
        employeeId: s.id,
        title: z.string(),
        status: z.literal("draft_requires_review"),
        legallyCertified: z.literal(false),
        source: z.string(),
        sourceCheckedOn: s.date,
        sections: z.strictObject({ label: z.string(), value: z.string() }).array(),
        text: z.string(),
      }),
    ),
  }),
  recordLaborDelivery: createRoute({
    security,
    method: "post",
    path: "/api/employees/{id}/labor-disclosures",
    operationId: "recordLaborDelivery",
    summary: "外部での通知書交付を記録",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          documentReference: reference,
          documentHash: z.string().regex(/^[0-9a-f]{64}$/),
          deliveredOn: s.date,
          method: z.enum(["paper", "electronic"]),
          electronicWishReference: reference.nullable().optional(),
          printable: z.boolean().optional(),
          idempotencyKey: key,
        }),
      ),
    },
    responses: ok(record),
  }),
  acknowledgeLaborDelivery: createRoute({
    security,
    method: "post",
    path: "/api/employees/{id}/labor-disclosures/receipt",
    operationId: "acknowledgeLaborDelivery",
    summary: "本人の受領確認または書面受領の担当者申告",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          deliveryId: s.id,
          receivedOn: s.date,
          kind: z.enum(["employee_self", "paper_operator_report"]),
          reference,
          idempotencyKey: key,
        }),
      ),
    },
    responses: ok(record),
  }),
  employeeRetention: createRoute({
    security,
    method: "get",
    path: "/api/employees/{id}/retention",
    operationId: "employeeRetention",
    summary: "帳簿棚卸しと保存期限・保全の照会（消去権限なし）",
    request: { headers, params },
    responses: ok(
      z.strictObject({
        employeeId: s.id,
        years: z.number().int(),
        inventoryId: s.id.nullable(),
        inventoryVerification: z.literal("operator_report"),
        entries: entry.extend({ origin: s.date.nullable(), erasableOn: s.date.nullable() }).array(),
        activeHolds: record.array(),
        history: record.array(),
        executionAuthorized: z.literal(false),
        automation: z.literal("no_erasure"),
        requiredBeforeAnonymization: z.string().array(),
      }),
    ),
  }),
  recordRetentionInventory: createRoute({
    security,
    method: "post",
    path: "/api/employees/{id}/retention/inventory",
    operationId: "recordRetentionInventory",
    summary: "帳簿別の保存起算を担当者が棚卸し申告",
    request: { headers, params, body: body(z.strictObject({ entries: entry.array().length(4), idempotencyKey: key })) },
    responses: ok(record),
  }),
  setEmployeeLegalHold: createRoute({
    security,
    method: "post",
    path: "/api/employees/{id}/retention/holds",
    operationId: "setEmployeeLegalHold",
    summary: "紛争等に伴う保存保留",
    request: { headers, params, body: body(z.strictObject({ reason: reference, reference, idempotencyKey: key })) },
    responses: ok(record),
  }),
  releaseEmployeeLegalHold: createRoute({
    security,
    method: "post",
    path: "/api/employees/{id}/retention/holds/release",
    operationId: "releaseEmployeeLegalHold",
    summary: "根拠と理由を記録して保存保留を解除",
    request: {
      headers,
      params,
      body: body(z.strictObject({ holdId: s.id, reason: reference, reference, idempotencyKey: key })),
    },
    responses: ok(record),
  }),
};
