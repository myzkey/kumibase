import { z } from "@hono/zod-openapi";
import { ATTENDANCE_LIMITS } from "@kumibase/attendance-domain";
import { LIMITS } from "@kumibase/platform-domain";

// HTTP の形を定義する。日付の実在・コードポイントの文字数・履歴などの業務制約は値オブジェクトでも検証する。
const text = (max: number) => z.string().openapi({ maxLength: max });
export const id = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
  .openapi({ format: "uuid" });
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .openapi({ format: "date" });
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const instant = z.number().int().nonnegative();
const version = z.number().int().positive();
export const expectedVersion = version.nullable();
export const role = z.enum(["admin", "hr", "advisor", "member"]);
export const employmentType = z.enum(["regular", "fixed_term", "part_time", "other"]);
export const gender = z.enum(["male", "female", "unspecified"]);
export const systemKind = z.enum(["fixed", "flex", "monthly_variable"]);
export const grantClass = z.enum(["full", "days4", "days3", "days2", "days1"]);
export const punchKind = z.enum(["clock_in", "clock_out", "break_start", "break_end"]);
export const source = z.enum(["web", "mobile", "api", "correction"]);
export const dayKind = z.enum(["workday", "holiday", "legal_holiday"]);
export const problemCode = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,127}$/);
const problemFields = { type: z.url(), title: z.string(), detail: z.string(), code: problemCode };
export const problemType = z.strictObject(problemFields).openapi("ProblemType");
// named strictObject の extend は、OpenAPI の allOf と additionalProperties:false が衝突するため形を共有する。
export const error = z
  .strictObject({ ...problemFields, status: z.number().int().min(400).max(599), instance: z.url() })
  .openapi("ProblemDetails");
export const employee = z
  .strictObject({
    id,
    employeeCode: text(LIMITS.employeeCode.max),
    name: text(LIMITS.personName.max),
    nameKana: text(LIMITS.personNameKana.max).nullable(),
    hireDate: date,
    retireDate: date.nullable(),
    version,
  })
  .openapi("Employee");
export const membership = z
  .strictObject({
    tenantId: id,
    tenantName: text(LIMITS.tenantName.max),
    kind: z.enum(["employee", "external"]),
    roles: role.array(),
    employeeId: id.nullable(),
  })
  .openapi("Membership");
export const me = z
  .strictObject({
    user: z.strictObject({ userId: id, email: text(LIMITS.email.max) }),
    memberships: membership.array(),
  })
  .openapi("Me");
export const workplace = z
  .strictObject({
    id,
    name: text(LIMITS.workplaceName.max),
    timeZone: text(LIMITS.timeZone.max),
    specialMeasure: z.boolean(),
    version,
  })
  .openapi("Workplace");
export const department = z
  .strictObject({
    id,
    name: text(LIMITS.departmentName.max),
    parentId: id.nullable(),
    closedAt: instant.nullable(),
    version,
  })
  .openapi("Department");
export const organization = z
  .strictObject({ workplaces: workplace.array(), departments: department.array(), personnelEnabled: z.boolean() })
  .openapi("Organization");
export const employment = z
  .strictObject({
    employeeId: id,
    version,
    entries: z
      .strictObject({
        effectiveFrom: date,
        workplaceId: id,
        departmentId: id.nullable(),
        jobTitle: text(LIMITS.jobTitle.max).nullable(),
        employmentType,
      })
      .array(),
  })
  .nullable()
  .openapi("Employment");
export const statutoryDetails = z.strictObject({
  careerHistory: z.string().max(2000).nullable(),
  workDescription: z.string().max(2000).nullable(),
  deathDate: date.nullable(),
  deathCause: z.string().max(1000).nullable(),
});
export const personnelFields = {
  statutoryDetails: statutoryDetails.nullish(),
  birthDate: date.nullable(),
  gender: gender.nullable(),
  address: text(LIMITS.address.max).nullable(),
  retireReason: text(LIMITS.retireReason.max).nullable(),
};
export const personnel = z
  .strictObject({ employeeId: id, ...personnelFields, anonymizedAt: instant.nullable(), version })
  .nullable()
  .openapi("Personnel");
export const schedule = z
  .strictObject({ start: z.number().int(), end: z.number().int(), breakSeconds: z.number().int() })
  .openapi("Schedule");
export const flexOperationReview = z.strictObject({
  agreementReference: z.string().trim().min(1).max(1000),
  rulesReference: z.string().trim().min(1).max(1000),
  autonomousStartEnd: z.literal(true),
  noCarry: z.literal(true),
  settlementAnchorDate: date.optional(),
  agreementFiledOn: date.optional(),
  partialPeriodMethod: z.literal("calendar_days").optional(),
});
export const flexDefinition = z
  .strictObject({
    settlementMonths: z.number().int().min(1).max(3),
    frameBasis: z.enum(["statutory", "scheduled_days"]),
    contractSeconds: z.number().nullable(),
    standardDaySeconds: z.number().int().positive().nullable().optional(),
    operationReview: flexOperationReview.nullish(),
  })
  .openapi("FlexDefinition");
export const system = z
  .strictObject({
    id,
    name: text(ATTENDANCE_LIMITS.workSystemName.max),
    version,
    entries: z
      .strictObject({
        effectiveFrom: date,
        kind: systemKind,
        schedule: schedule.nullable(),
        fixedWeekdays: z
          .strictObject({ day: z.number().int().min(0).max(6), schedule: schedule.nullable() })
          .array()
          .nullable()
          .optional(),
        flex: flexDefinition.nullable(),
      })
      .array(),
  })
  .openapi("WorkSystem");
export const legalHoliday = z.strictObject({
  kind: z.enum(["weekday", "calendar"]),
  day: z.number().int().min(0).max(6).nullable(),
});
export const workRule = z
  .strictObject({
    workplaceId: id,
    version,
    entries: z
      .strictObject({
        effectiveFrom: date,
        weekStart: z.number().int().min(0).max(6),
        closingDay: z.number().int().min(0).max(28),
        autoDeductBreak: z.boolean(),
        legalHoliday,
      })
      .array(),
  })
  .nullable();
export const holidayCalendar = z
  .strictObject({
    workplaceId: id,
    version,
    entries: z
      .strictObject({
        effectiveFrom: date,
        weekdays: z.number().int().min(0).max(6).array(),
        includeNationalHolidays: z.boolean(),
      })
      .array(),
  })
  .nullable();
export const workplaceSettings = z.strictObject({ workRule, holidayCalendar }).openapi("WorkplaceSettings");
export const hourlyLeaveAgreement = z.strictObject({
  reference: z.string().min(1).max(1000),
  yearStartMonthDay: z.string().regex(/^\d{2}-\d{2}$/),
  hoursPerDay: z.number().int().min(1).max(24),
  unitHours: z.number().int().min(1).max(24).nullable(),
});
export const assignment = z
  .strictObject({
    employeeId: id,
    version,
    entries: z
      .strictObject({
        effectiveFrom: date,
        workSystemId: id,
        leaveGrantClass: grantClass,
        leaveGrantMethod: z.string(),
        weeklyWorkdays: z.number().int().nullable(),
        hourlyLeaveAgreement: hourlyLeaveAgreement.nullish(),
        annualWorkdays: z.number().int().nullable().optional(),
        weeklyContractSeconds: z.number().int().nullable().optional(),
      })
      .array(),
  })
  .nullable()
  .openapi("Assignment");
export const shift = z.strictObject({ id, date, schedule: schedule.nullable() }).openapi("Shift");
export const override = z.strictObject({ id, date, kind: dayKind }).openapi("CalendarOverride");
// 保存済みの再送応答も含め、列挙値を実行時にも照合する。
export const punch = z
  .strictObject({ id, employeeId: id, kind: punchKind, source, occurredAt: instant, recordedAt: instant })
  .openapi("Punch");
export const context = z
  .strictObject({
    employeeId: id,
    employeeName: z.string(),
    serverTime: instant,
    currentWorkplaceId: id.nullable(),
    canPunch: z.boolean(),
    issues: z.string().array(),
    workplaces: z
      .strictObject({
        id,
        name: z.string(),
        timeZone: z.string(),
        today: date,
        defaultMonth: month.nullable(),
        closingDay: z.number().int().nullable(),
      })
      .array(),
    departments: z.strictObject({ id, name: z.string() }).array(),
    systems: z.strictObject({ id, name: z.string(), kind: systemKind }).array(),
  })
  .openapi("AttendanceContext");
const seconds = z.number(); // 法定総枠は小数秒を含む。整数への丸めはしない。
const interval = z.strictObject({ start: instant, end: instant });
export const warning = z
  .strictObject({
    code: z.enum([
      "protected_work_prohibited",
      "protected_prescribed_overtime",
      "protected_statutory_overtime",
      "protected_holiday_work",
      "protected_night_work",
      "protected_monthly_overtime",
      "protected_annual_overtime",
      "work_protection_requires_review",
      "birth_date_confirmation_required",
      "missing_work_record",
      "leave_work_overlap",
      "absence_work_overlap",
      "period_boundary_requires_review",
      "absence_leave_overlap",
      "missing_clock_out",
      "duplicate_break_start",
      "continued_past_next_scheduled_start",
      "clock_out_without_clock_in",
      "break_without_clock_in",
      "break_end_without_start",
      "break_not_ended",
      "insufficient_break",
      "overlapping_absence",
      "overtime_premium_transition_requires_review",
      "schedule_classification_requires_review",
      "auto_break_deducted",
      "flex_frame_exceeds_legal",
      "variable_schedule_missing",
    ]),
    date: date.optional(),
    at: instant.optional(),
    detail: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  })
  .openapi("Warning");
const day = z
  .strictObject({
    date,
    workedSeconds: seconds,
    legalHolidaySeconds: seconds,
    lateNightSeconds: seconds,
    recordedBreakSeconds: seconds,
    deductedBreakSeconds: seconds,
    withinScheduledSeconds: seconds,
    extraWithinStatutorySeconds: seconds,
    overtimeSeconds: seconds,
    workIntervals: interval.array(),
  })
  .openapi("DayResult");
const totals = z.strictObject({
  workedSeconds: seconds,
  statutorySeconds: seconds,
  withinScheduledSeconds: seconds,
  extraWithinStatutorySeconds: seconds,
  overtimeSeconds: seconds,
  overtimeOver60hSeconds: seconds,
  lateNightSeconds: seconds,
  legalHolidaySeconds: seconds,
  paidLeaveSeconds: seconds,
  deferredOvertimeSeconds: seconds.optional(),
});
const flexSummary = z.strictObject({
  legalFrameNumerator: seconds.optional(),
  actualSeconds: seconds,
  leaveSeconds: seconds,
  legalFrameSeconds: seconds,
  contractSeconds: seconds,
  overtimeSeconds: seconds,
});
const flex = z
  .strictObject({
    settlementContractSeconds: seconds.optional(),
    legalFrameSeconds: seconds,
    contractSeconds: seconds,
    actualSeconds: seconds,
    leaveSeconds: seconds,
    monthlyAverageFrameSeconds: seconds.nullable(),
    withinStatutoryExcessSeconds: seconds,
    shortageSeconds: seconds,
    settlementClosed: z.boolean(),
    summary: flexSummary,
  })
  .nullable();
export const monthly = z
  .strictObject({
    employeeId: id,
    workplaceId: id,
    month,
    isClosed: z.boolean(),
    period: z.strictObject({ start: date, end: date }),
    workSystem: systemKind,
    days: day.array(),
    totals,
    flex,
    warnings: warning.array(),
  })
  .openapi("MonthlyReport");
export const daily = z
  .strictObject({ employeeId: id, workplaceId: id, month, date, isClosed: z.boolean(), day, warnings: warning.array() })
  .openapi("DailyReport");
export const audit = z
  .strictObject({
    ok: z.boolean(),
    sealed: z.number().int(),
    unsealed: z.number().int(),
    brokenAt: z.number().int().optional(),
  })
  .openapi("AuditVerification");
export const input = {
  setup: z.object({
    setupToken: text(LIMITS.setupToken.max),
    tenantName: text(LIMITS.tenantName.max),
    adminEmail: text(LIMITS.email.max),
  }),
  accept: z.object({ token: z.string(), name: text(LIMITS.personName.max), password: text(LIMITS.password.max) }),
  acceptExisting: z.object({ token: z.string() }),
  invite: z.object({
    email: text(LIMITS.email.max),
    kind: z.enum(["employee", "external"]),
    roles: role.array(),
    employeeId: id.nullish(),
  }),
  register: z.object({
    employeeCode: text(LIMITS.employeeCode.max),
    name: text(LIMITS.personName.max),
    nameKana: text(LIMITS.personNameKana.max).nullish(),
    hireDate: date,
  }),
  rename: z.object({
    name: text(LIMITS.personName.max),
    nameKana: text(LIMITS.personNameKana.max).nullish(),
    expectedVersion: version,
  }),
  workplace: z.object({
    name: text(LIMITS.workplaceName.max),
    specialMeasure: z.boolean(),
    timeZone: text(LIMITS.timeZone.max),
  }),
  department: z.object({ name: text(LIMITS.departmentName.max), parentId: id.nullable() }),
  employment: z.object({
    effectiveFrom: date,
    workplaceId: id,
    departmentId: id.nullable(),
    jobTitle: text(LIMITS.jobTitle.max).nullable(),
    employmentType,
    expectedVersion,
  }),
  personnel: z.object({ ...personnelFields, expectedVersion }),
  system: z.object({
    name: text(ATTENDANCE_LIMITS.workSystemName.max),
    effectiveFrom: date,
    definition: z.object({
      kind: systemKind,
      schedule: schedule.nullish(),
      fixedWeekdays: z
        .strictObject({ day: z.number().int().min(0).max(6), schedule: schedule.nullable() })
        .array()
        .nullish(),
      flex: flexDefinition.extend({ contractSeconds: z.number().int().nullish() }).nullish(),
    }),
  }),
  rule: z.object({
    correctionReason: z.string().min(1).max(1000).optional(),
    effectiveFrom: date,
    weekStart: z.number().int(),
    closingDay: z.number().int(),
    autoDeductBreak: z.boolean(),
    legalHoliday: legalHoliday.extend({ day: z.number().int().nullish() }),
    expectedVersion,
  }),
  calendar: z.object({
    correctionReason: z.string().min(1).max(1000).optional(),
    effectiveFrom: date,
    weekdays: z.number().int().array(),
    includeNationalHolidays: z.boolean(),
    expectedVersion,
  }),
  override: z.object({ date, kind: dayKind }),
  assignment: z.object({
    correctionReason: z.string().min(1).max(1000).optional(),
    effectiveFrom: date,
    workSystemId: id,
    leaveGrantClass: grantClass,
    leaveGrantMethod: z.string(),
    weeklyWorkdays: z.number().int().nullable(),
    hourlyLeaveAgreement: hourlyLeaveAgreement.extend({ unitHours: z.number().int().min(1).max(24) }).nullish(),
    annualWorkdays: z.number().int().min(1).max(366).nullish(),
    weeklyContractSeconds: z.number().int().min(1).max(604800).nullish(),
    expectedVersion,
  }),
  shift: z.object({ date, schedule: schedule.nullish(), replacesId: id.nullable() }),
  punch: z.object({
    kind: punchKind,
    source: source.nullish(),
    occurredAt: instant.nullish(),
    location: z.object({ lat: z.number(), lng: z.number() }).nullish(),
  }),
};

export const flexForecast = z
  .strictObject({
    employeeId: id,
    workplaceId: id,
    month,
    asOf: instant,
    today: date,
    period: z.strictObject({ start: date, end: date }),
    status: z.enum(["ready", "provisional"]),
    actualSeconds: z.number().int().nonnegative(),
    paidLeaveSeconds: z.number().int().nonnegative(),
    futurePaidLeaveSeconds: z.number().int().nonnegative(),
    contractCreditSeconds: z.number().int().nonnegative(),
    futureContractCreditSeconds: z.number().int().nonnegative(),
    legalFrameSeconds: z.number().int().nonnegative(),
    contractSeconds: z.number().int().nonnegative(),
    remainingContractSeconds: z.number().int().nonnegative(),
    remainingLegalFrameSeconds: z.number().int().nonnegative(),
    projectedActualSeconds: z.number().int().nonnegative(),
    projectedOvertimeSeconds: z.number().int().nonnegative(),
    projectedShortageSeconds: z.number().int().nonnegative(),
    projectedContractExcessSeconds: z.number().int().nonnegative(),
    paceSeconds: z.number().int().nonnegative(),
    paceBasis: z.enum(["actual_workdays", "standard_day"]),
    remainingWorkdays: z.number().int().nonnegative(),
    days: z
      .strictObject({
        date,
        actualSeconds: z.number().int().nonnegative(),
        paidLeaveSeconds: z.number().int().nonnegative(),
        legalHoliday: z.boolean(),
        scheduledHoliday: z.boolean(),
        absent: z.boolean(),
        plannedSeconds: z.number().int().nonnegative(),
        standardDaySeconds: z.number().int().positive(),
        suspended: z.boolean(),
        absenceSeconds: z.number().int().nonnegative().optional(),
        contractCreditSeconds: z.number().int().nonnegative().optional(),
        recordedSeconds: z.number().int().nonnegative(),
        missingRecord: z.boolean(),
        editable: z.boolean(),
      })
      .array(),
  })
  .openapi("FlexForecast");

export const flexForecastSummary = z
  .strictObject({
    workplaces: z.strictObject({ workplaceId: id, workplaceName: z.string() }).array().optional(),
    employeeId: id,
    employeeCode: z.string(),
    employeeName: z.string(),
    workplaceId: id.nullable(),
    workplaceName: z.string().nullable(),
    month,
    period: z.strictObject({ start: date, end: date }).nullable(),
    workSystem: systemKind.nullable(),
    status: z.enum([
      "ready",
      "provisional",
      "unsupported",
      "unconfigured",
      "review_required",
      "not_active",
      "not_started",
    ]),
    reasonCode: z.string().nullable(),
    asOf: instant,
    actualSeconds: z.number().nonnegative().nullable(),
    projectedOvertimeSeconds: z.number().nonnegative().nullable(),
    projectedShortageSeconds: z.number().nonnegative().nullable(),
  })
  .openapi("FlexForecastSummary");

export const flexPeriodConditionsInput = z
  .strictObject({
    start: date,
    end: date,
    contractSeconds: z.number().int().min(0).max(576000),
    reference: z.string().min(1).max(1000),
    segments: z
      .strictObject({
        start: date,
        end: date,
        standardDaySeconds: z.number().int().min(60).max(86400),
        suspended: z.boolean(),
      })
      .array()
      .min(1)
      .max(31),
  })
  .openapi("FlexPeriodConditionsInput");
export const flexPeriodConditions = z
  .strictObject({
    employeeId: id,
    workplaceId: id,
    month,
    version: expectedVersion,
    period: z.strictObject({ start: date, end: date }),
    conditions: flexPeriodConditionsInput.nullable(),
    defaults: z.strictObject({ contractSeconds: z.number().int(), standardDaySeconds: z.number().int() }),
  })
  .openapi("FlexPeriodConditions");

export const workRestriction = z.strictObject({
  kind: z.enum([
    "no_prescribed_overtime",
    "no_statutory_overtime",
    "no_holiday_work",
    "no_night_work",
    "overtime_24_150",
    "no_work",
  ]),
  basis: z.enum(["maternity", "childcare", "caregiving", "company"]),
  start: date,
  end: date,
  requestedOn: date,
  reference: z.string().min(1).max(1000),
  childBirthDate: date.nullable(),
  annualStart: date.nullable(),
});
export const maternityConditions = z.strictObject({
  dueDate: date,
  birthDate: date.nullable(),
  multipleBirths: z.boolean(),
  prenatalStart: date.nullable(),
  requestedOn: date.nullable(),
  earlyReturnDate: date.nullable(),
  medicalDate: date.nullable(),
  medicalReference: z.string().min(1).max(1000).nullable(),
  dutiesReference: z.string().min(1).max(1000).nullable(),
  paid: z.boolean(),
  contractTreatment: z.enum(["unchanged", "exclude", "credit"]),
});
export const workProtectionConditions = z
  .strictObject({
    reference: z.string().min(1).max(1000),
    restrictions: workRestriction.array().max(50),
    maternity: maternityConditions.nullable(),
  })
  .openapi("WorkProtectionConditions");
export const employeeWorkProtection = z
  .strictObject({
    employeeId: id,
    version: expectedVersion,
    recordedAt: instant.nullable(),
    conditions: workProtectionConditions.nullable(),
    maternityPeriod: z
      .strictObject({
        start: date.nullable(),
        end: date,
        provisional: z.boolean(),
        earliestReturnDate: date,
        ordinaryReturnDate: date,
      })
      .nullable(),
  })
  .openapi("EmployeeWorkProtection");
