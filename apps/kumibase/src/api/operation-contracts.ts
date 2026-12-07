import { createRoute, z } from "@hono/zod-openapi";

import { agreementConditionRoutes } from "./agreement-condition-contracts.ts";
import { laborRoutes } from "./labor-contracts.ts";
import * as s from "./schemas.ts";

const headers = z.object({ "x-kumibase-tenant": s.id.optional(), origin: z.string().optional() });
const params = z.object({ id: s.id });
const period = z.object({ workplaceId: s.id, month: s.month });
const json = <S extends z.ZodType>(schema: S) => ({ content: { "application/json": { schema } } });
const body = <S extends z.ZodType>(schema: S) => ({ required: true as const, ...json(schema) });
const ok = <S extends z.ZodType>(schema: S) => ({
  200: { description: "成功", ...json(schema) },
  ...Object.fromEntries(
    [400, 401, 403, 404, 409, 413, 429, 500].map((code) => [
      code,
      {
        description: "入力・権限・業務状態のエラー",
        content: { "application/problem+json": { schema: s.error } },
      },
    ]),
  ),
});
const reason = z.string().min(1).max(1000);
const sec = z.number().int().nonnegative();
export const attendanceRequest = z
  .strictObject({
    id: s.id,
    employeeId: s.id,
    requestedBy: s.id,
    date: s.date,
    type: z.string(),
    status: z.string(),
    reason: z.string().nullable(),
    steps: z.number().int(),
    currentStep: z.number().int().nullable(),
    version: z.number().int(),
    createdAt: s.instant,
    corrections: z.strictObject({ target: s.id.nullable(), kind: s.punchKind, at: s.instant.nullable() }).array(),
    leave: z.strictObject({ unit: z.string(), hours: z.number().nullable() }).nullable(),
    decisions: z
      .strictObject({
        step: z.number().int(),
        by: s.id,
        decision: z.string(),
        comment: z.string().nullable(),
        at: s.instant,
      })
      .array(),
  })
  .openapi("AttendanceRequest");
const grant = z.strictObject({ id: s.id, date: s.date, days: z.number(), expiresOn: s.date });
const usage = z.strictObject({
  id: s.id,
  date: s.date,
  unit: z.string(),
  hours: z.number().nullable(),
  origin: z.string(),
  cancelledAt: s.instant.nullable(),
});
const file = z.strictObject({ fileName: z.string(), content: z.string() });
const special = z.strictObject({
  monthlyWithHoliday: sec,
  annual: sec,
  maxMonthsOverGeneral: z.number().int().min(0).max(6),
});
const agreement = z.strictObject({
  id: s.id,
  workplaceId: s.id,
  periodStart: s.date,
  periodEnd: s.date,
  filedOn: s.date.nullable(),
  version: z.number().int(),
  yearlyVariable: z.boolean().optional(),
  general: z.strictObject({ monthly: sec, annual: sec }),
  special: special.optional(),
});
const member = z.strictObject({
  id: s.id,
  userId: s.id,
  userName: z.string().nullable(),
  email: z.string().nullable(),
  employeeId: s.id.nullable(),
  kind: z.string(),
  roles: s.role.array(),
  suspendedAt: s.instant.nullable(),
  version: z.number().int(),
});
const absence = z.strictObject({
  managedByWorkProtection: z.boolean().optional(),
  id: s.id,
  employeeId: s.id,
  start: s.date,
  end: s.date,
  unit: z.enum(["day", "hours"]),
  secondsPerDay: sec.nullable(),
  kind: z.string(),
  paid: z.boolean(),
  attendanceTreatment: z.string(),
  contractTreatment: z.enum(["unchanged", "exclude", "credit"]).nullable(),
  reference: z.string(),
  cancelledAt: s.instant.nullable(),
});
const timeDelta = z.strictObject({ before: sec, after: sec, delta: z.number().int() });
const payrollTimes = z.strictObject({
  workedSeconds: timeDelta,
  statutorySeconds: timeDelta,
  withinScheduledSeconds: timeDelta,
  extraWithinStatutorySeconds: timeDelta,
  overtimeSeconds: timeDelta,
  overtimeOver60hSeconds: timeDelta,
  lateNightSeconds: timeDelta,
  legalHolidaySeconds: timeDelta,
  paidLeaveSeconds: timeDelta,
});
const payrollAbsence = z.strictObject({
  contractTreatment: z.enum(["unchanged", "exclude", "credit"]).nullable().optional(),
  id: s.id,
  kind: z.string(),
  start: s.date,
  end: s.date,
  unit: z.enum(["day", "hours"]),
  secondsPerDay: z.number().int().nullable(),
  paid: z.boolean(),
  attendanceTreatment: z.enum(["deemed", "exclude", "ordinary_absence"]),
});
const payrollFlexFacts = z
  .strictObject({
    settlementClosed: z.boolean(),
    shortageSeconds: sec,
    withinStatutoryExcessSeconds: sec,
    deferredOvertimeSeconds: sec,
  })
  .nullable();
const payrollIdentity = z.strictObject({ employeeId: s.id, code: z.string(), name: z.string(), inputHash: z.string() });
const receipt = period.extend({
  closingSeq: z.number().int().positive(),
  receiptId: s.id,
  exportHash: z.string(),
  destination: z.string(),
  externalReference: z.string(),
  receivedAt: s.instant,
  recordedAt: s.instant,
  recordedBy: s.id,
  unit: z.literal("seconds"),
  acknowledgmentKind: z.literal("operator_report"),
});
export const operationRoutes = {
  ...agreementConditionRoutes,
  attendanceRequestComparison: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/requests/{id}/comparison",
    operationId: "attendanceRequestComparison",
    summary: "訂正対象の原打刻と申請後の比較",
    request: { headers, params },
    responses: ok(
      z
        .strictObject({
          target: s.id.nullable(),
          beforeAt: s.instant.nullable(),
          beforeKind: s.punchKind.nullable(),
          afterAt: s.instant.nullable(),
          afterKind: s.punchKind,
        })
        .array(),
    ),
  }),
  approvalCapacity: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/approval-capacity",
    operationId: "approvalCapacity",
    summary: "申請者と対象本人を除く承認可能人数",
    request: { headers, params },
    responses: ok(z.strictObject({ employeeId: s.id, available: z.number().int().nonnegative() })),
  }),
  setWorkSystem: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "put",
    path: "/api/attendance/work-systems/{id}",
    operationId: "setWorkSystem",
    summary: "勤務制度の未来版追加・理由付き差替え",
    request: {
      headers,
      params,
      body: body(
        s.input.system.extend({ expectedVersion: z.number().int().positive(), correctionReason: reason.optional() }),
      ),
    },
    responses: ok(s.system),
  }),
  cancelFutureSetting: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/future-settings/cancel",
    operationId: "cancelFutureSetting",
    summary: "原本を保持して適用前の設定版を理由付き取消し",
    request: {
      headers,
      body: body(
        z.strictObject({
          kind: z.enum(["work_system", "work_rule", "holiday_calendar", "attendance_assignment"]),
          id: s.id,
          effectiveFrom: s.date,
          expectedVersion: z.number().int().positive(),
          reason,
        }),
      ),
    },
    responses: ok(z.strictObject({ cancelled: z.literal(true) })),
  }),
  ...laborRoutes,
  payrollDiff: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/exports/payroll/diff",
    operationId: "payrollDiff",
    summary: "旧確定版と再締め版の給与時間差分",
    request: {
      headers,
      query: period.extend({
        fromClosingSeq: z.coerce.number().int().positive(),
        toClosingSeq: z.coerce.number().int().positive(),
      }),
    },
    responses: ok(
      period.extend({
        fromClosingSeq: z.number().int(),
        toClosingSeq: z.number().int(),
        unit: z.literal("seconds"),
        rows: z
          .strictObject({
            employeeId: s.id,
            beforeFlex: payrollFlexFacts,
            afterFlex: payrollFlexFacts,
            beforeIdentity: payrollIdentity.nullable(),
            afterIdentity: payrollIdentity.nullable(),
            beforeReviewIssues: z.string().array(),
            afterReviewIssues: z.string().array(),
            beforeAbsences: payrollAbsence.array(),
            afterAbsences: payrollAbsence.array(),
            beforeAbsencesCaptured: z.boolean(),
            afterAbsencesCaptured: z.boolean(),
            change: z.enum(["added", "removed", "changed", "unchanged"]),
            seconds: payrollTimes,
          })
          .array(),
        totals: payrollTimes,
        requiresPayrollReview: z.boolean(),
      }),
    ),
  }),
  payrollReceipts: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/exports/payroll/receipts",
    operationId: "payrollReceipts",
    summary: "給与連携の受領申告と再照合が必要な版",
    request: {
      headers,
      query: period.extend({
        after: z.coerce.number().int().nonnegative().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      }),
    },
    responses: ok(
      period.extend({
        currentClosingSeq: z.number().int().nullable(),
        isClosed: z.boolean(),
        rows: receipt.extend({ auditId: z.number().int(), needsReconciliation: z.boolean() }).array(),
        nextCursor: z.number().int().nullable(),
      }),
    ),
  }),
  acknowledgePayroll: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/exports/payroll/receipts",
    operationId: "acknowledgePayroll",
    summary: "確定版・ファイルhashを指定して給与連携の受領を申告",
    request: {
      headers,
      body: body(
        period.extend({
          closingSeq: z.number().int().positive(),
          exportHash: z.string().regex(/^[0-9a-f]{64}$/),
          destination: z.string().min(1).max(100),
          externalReference: z.string().min(1).max(200),
          receivedAt: s.instant,
          idempotencyKey: z.string().min(1).max(128),
        }),
      ),
    },
    responses: ok(receipt),
  }),
  attendanceCompliance: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/compliance",
    operationId: "attendanceCompliance",
    summary: "36協定の実績・予兆・未判定を確認",
    request: { headers, params, query: period.extend({ laborHistoryReference: z.string().max(1000).optional() }) },
    responses: ok(
      period.extend({
        employeeId: s.id,
        agreementId: s.id.nullable(),
        status: z.enum(["checked", "incomplete"]),
        findings: z
          .strictObject({
            code: z.string(),
            severity: z.enum(["violation", "warning"]),
            periodStart: s.date,
            detail: z.record(z.string(), z.union([z.number(), z.string()])),
          })
          .array(),
      }),
    ),
  }),
  auditEvents: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/audit/events",
    operationId: "auditEvents",
    summary: "会社内の監査履歴をページ取得",
    request: {
      headers,
      query: z.object({
        after: z.coerce.number().int().nonnegative().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      }),
    },
    responses: ok(
      z.strictObject({
        items: z
          .strictObject({
            id: z.number().int(),
            at: s.instant,
            actorUserId: s.id.nullable(),
            action: z.string(),
            subject: z.string(),
            data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.string().array()])),
            sealed: z.boolean(),
          })
          .array(),
        next: z.number().int().nullable(),
      }),
    ),
  }),
  employeeAbsences: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/absences",
    operationId: "employeeAbsences",
    summary: "年休と別管理する休暇・休業",
    request: { headers, params },
    responses: ok(absence.array()),
  }),
  recordEmployeeAbsence: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/employees/{id}/absences",
    operationId: "recordEmployeeAbsence",
    summary: "労務担当が確認した休業を記録",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          start: s.date,
          end: s.date,
          kind: z.enum([
            "maternity",
            "childcare",
            "birth_childcare",
            "caregiving",
            "child_nursing",
            "care_leave",
            "menstrual",
            "special",
            "occupational_injury",
            "company_shutdown",
            "personal_sickness",
          ]),
          paid: z.boolean(),
          companyDeemsAttendance: z.boolean(),
          reference: reason,
          unit: z.enum(["day", "hours"]),
          secondsPerDay: sec.nullable(),
          contractTreatment: z.enum(["unchanged", "exclude", "credit"]).nullish(),
        }),
      ),
    },
    responses: ok(absence),
  }),
  cancelEmployeeAbsence: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/employees/{id}/absences/cancel",
    operationId: "cancelEmployeeAbsence",
    summary: "休業記録を履歴付きで取消し",
    request: { headers, params, body: body(z.strictObject({ id: s.id, reason })) },
    responses: ok(absence),
  }),

  operationRequests: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/requests",
    operationId: "operationRequests",
    summary: "本人の申請または承認待ち一覧",
    request: { headers, query: z.object({ employeeId: s.id.optional() }) },
    responses: ok(attendanceRequest.array()),
  }),
  submitAttendanceRequest: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/requests",
    operationId: "submitAttendanceRequest",
    summary: "打刻訂正・休暇の申請",
    request: {
      headers,
      body: body(
        z.strictObject({
          employeeId: s.id,
          date: s.date,
          type: z.enum(["punch_correction", "leave", "break_waiver"]),
          reason,
          idempotencyKey: z.string().min(1).max(128).optional(),
          steps: z.number().int().min(1).max(5).optional(),
          corrections: z
            .strictObject({ target: s.id.nullable(), kind: s.punchKind, at: s.instant.nullable() })
            .array()
            .max(100)
            .optional(),
          unit: z.enum(["day", "half", "hours"]).optional(),
          hours: sec.nullish(),
        }),
      ),
    },
    responses: ok(attendanceRequest),
  }),
  decideAttendanceRequest: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/requests/{id}/decision",
    operationId: "decideAttendanceRequest",
    summary: "申請を承認・却下・取下げ",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          expectedVersion: z.number().int().positive(),
          decision: z.enum(["approve", "reject", "withdraw"]),
          comment: z.string().max(1000).nullish(),
        }),
      ),
    },
    responses: ok(attendanceRequest),
  }),
  employeeLeave: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/leave",
    operationId: "employeeLeave",
    summary: "年休実績・予約・付与予定・取得義務",
    request: { headers, params, query: z.object({ asOf: s.date }) },
    responses: ok(
      z.strictObject({
        employeeId: s.id,
        asOf: s.date,
        balance: z.strictObject({ days: z.number(), hours: z.number() }),
        grants: grant.array(),
        usages: usage.array(),
        errors: z.strictObject({ code: z.string(), usageId: z.string() }).array(),
        obligations: z
          .strictObject({
            grantId: s.id,
            deadline: s.date,
            required: z.number(),
            taken: z.number(),
            remaining: z.number(),
            status: z.string(),
          })
          .array(),
        projectedAsOf: s.date,
        projectedBalance: z.strictObject({ days: z.number(), hours: z.number() }),
        reservations: z
          .strictObject({
            usageId: z.string(),
            date: s.date,
            allocations: z
              .strictObject({ usageId: z.string(), grantId: z.string(), days: z.number(), hours: z.number() })
              .array(),
            errors: z.strictObject({ code: z.string(), usageId: z.string() }).array(),
          })
          .array(),
        conversionAdjustments: z
          .strictObject({
            date: s.date,
            grantId: z.string(),
            oldHoursPerDay: z.number(),
            newHoursPerDay: z.number(),
            beforeHours: z.number(),
            afterHours: z.number(),
          })
          .array(),
        dueGrants: z
          .strictObject({
            date: s.date,
            index: z.number().int(),
            days: z.number(),
            expiresOn: s.date,
            attendancePeriod: z.strictObject({ start: s.date, end: s.date }),
          })
          .array(),
      }),
    ),
  }),
  grantEmployeeLeave: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/employees/{id}/leave/grants",
    operationId: "grantEmployeeLeave",
    summary: "出勤率確認と年休付与",
    request: {
      headers,
      params,
      body: body(z.strictObject({ date: s.date, days: z.number().positive(), reason, attended: sec, workdays: sec })),
    },
    responses: ok(grant),
  }),
  cancelEmployeeLeave: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/leave-usages/{id}/cancel",
    operationId: "cancelEmployeeLeave",
    summary: "取得取消し（原記録保持）",
    request: { headers, params, body: body(z.strictObject({ reason })) },
    responses: ok(usage),
  }),
  operationAgreements: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/agreements",
    operationId: "operationAgreements",
    summary: "事業場の36協定一覧",
    request: { headers, query: z.object({ workplaceId: s.id }) },
    responses: ok(agreement.array()),
  }),
  saveOvertimeAgreement: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/agreements",
    operationId: "saveOvertimeAgreement",
    summary: "届出済み36協定の登録",
    request: {
      headers,
      body: body(
        z.strictObject({
          workplaceId: s.id,
          periodStart: s.date,
          generalMonthly: sec,
          generalAnnual: sec,
          special: special.nullable(),
          filedOn: s.date,
        }),
      ),
    },
    responses: ok(agreement),
  }),
  operationClosing: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/closing",
    operationId: "operationClosing",
    summary: "締め状態・解除理由・履歴",
    request: { headers, query: period },
    responses: ok(
      z.strictObject({
        workplaceId: s.id,
        month: s.month,
        isClosed: z.boolean(),
        version: z.number().int().nullable(),
        closingSeq: z.number().int().nullable(),
        events: z
          .strictObject({
            seq: z.number().int(),
            kind: z.string(),
            by: s.id,
            reason: z.string().nullable(),
            at: s.instant,
          })
          .array(),
      }),
    ),
  }),
  closeAttendance: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/closing/close",
    operationId: "closeAttendance",
    summary: "警告・未承認・36協定を点検して月度確定",
    request: {
      headers,
      body: body(
        period.extend({
          laborHistoryReference: z.string().max(1000).optional(),
          reviewedViolationReason: z.string().max(1000).optional(),
          agreementDetailReference: z.string().min(1).max(1000).optional().openapi({
            deprecated: true,
            description: "旧形式の補足参照。構造化した36協定条件の登録・実績照合の代わりにはなりません。",
          }),
          specialClauseActivations: z
            .strictObject({
              employeeId: s.id,
              periodStart: s.date,
              reference: reason,
              temporaryReason: z.string().min(1).max(2000),
              procedureAt: s.instant,
              procedureContent: z.string().min(1).max(2000),
              procedureParties: z.string().min(1).max(500),
              healthMeasureReference: reason,
            })
            .array()
            .max(50)
            .optional(),
        }),
      ),
    },
    responses: ok(
      z.strictObject({
        workplaceId: s.id,
        month: s.month,
        isClosed: z.boolean(),
        closingSeq: z.number().int().nullable(),
        employees: z.number().int(),
      }),
    ),
  }),
  reopenAttendance: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/attendance/closing/reopen",
    operationId: "reopenAttendance",
    summary: "理由付き締め解除",
    request: { headers, body: body(period.extend({ reason, expectedVersion: z.number().int().positive() })) },
    responses: ok(
      z.strictObject({ workplaceId: s.id, month: s.month, isClosed: z.boolean(), version: z.number().int() }),
    ),
  }),
  payrollFile: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/exports/payroll",
    operationId: "payrollFile",
    summary: "締め版を指定した給与CSVとハッシュ",
    request: { headers, query: period.extend({ closingSeq: z.coerce.number().int().positive().optional() }) },
    responses: ok(file.extend({ closingSeq: z.number().int(), hash: z.string(), unit: z.literal("seconds") })),
  }),
  attendanceBookFile: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/exports/attendance",
    operationId: "attendanceBookFile",
    summary: "警告付き出勤簿CSV",
    request: { headers, params, query: period },
    responses: ok(file.extend({ isClosed: z.boolean() })),
  }),
  annualLeaveBookFile: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/exports/annual-leave",
    operationId: "annualLeaveBookFile",
    summary: "年休管理簿CSV",
    request: { headers, params, query: z.object({ asOf: s.date }) },
    responses: ok(file),
  }),
  workerRegisterFile: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/attendance/employees/{id}/exports/worker-register",
    operationId: "workerRegisterFile",
    summary: "法定項目を確認した労働者名簿CSV",
    request: { headers, params, query: z.object({ asOf: s.date }) },
    responses: ok(file),
  }),
  operationMembers: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "get",
    path: "/api/members",
    operationId: "operationMembers",
    summary: "会社への所属と停止状態",
    request: { headers },
    responses: ok(member.array()),
  }),
  changeOperationMember: createRoute({
    security: [{ session: [] }, { secureSession: [] }],
    method: "post",
    path: "/api/members/{id}",
    operationId: "changeOperationMember",
    summary: "権限変更・所属停止",
    request: {
      headers,
      params,
      body: body(
        z.strictObject({
          expectedVersion: z.number().int().positive(),
          roles: s.role.array().optional(),
          suspend: z.boolean().optional(),
          employeeId: s.id.nullable().optional(),
        }),
      ),
    },
    responses: ok(
      z.strictObject({
        id: s.id,
        version: z.number().int(),
        suspendedAt: s.instant.nullable(),
        roles: s.role.array(),
        employeeId: s.id.nullable(),
      }),
    ),
  }),
};
