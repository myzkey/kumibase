import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  primaryKey,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

import { employees, tenants } from "./platform-schema.ts";

/** 業務の永続化。両方言で表名・列名・制約を揃える(ADR-0003)。履歴のヘッダーが楽観ロックの版を持つ。 */
export const workplaces = sqliteTable(
  "workplaces",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    name: text("name").notNull(),
    specialMeasure: integer("special_measure").notNull(),
    timezone: text("timezone").notNull(),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("workplaces_tenant_id_id").on(t.tenantId, t.id),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    check(
      "workplaces_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("workplaces_name", sql`(length(name) BETWEEN 1 AND 100) IS TRUE`),
    check("workplaces_special_measure", sql`(special_measure IN (0,1)) IS TRUE`),
    check(
      "workplaces_timezone",
      sql`(length(timezone) BETWEEN 1 AND 64 AND timezone GLOB '[A-Za-z]*' AND timezone NOT GLOB '*[^A-Za-z0-9_+/-]*') IS TRUE`,
    ),
    check(
      "workplaces_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "workplaces_timestamps",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE`,
    ),
  ],
);

export const departments = sqliteTable(
  "departments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    parentId: text("parent_id"),
    name: text("name").notNull(),
    closedAt: integer("closed_at"),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("departments_tenant_id_id").on(t.tenantId, t.id),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.parentId], foreignColumns: [t.tenantId, t.id] }),
    check(
      "departments_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("departments_name", sql`(length(name) BETWEEN 1 AND 100) IS TRUE`),
    check("departments_parent", sql`(parent_id IS NULL OR parent_id <> id) IS TRUE`),
    check(
      "departments_closed_at",
      sql`(closed_at IS NULL OR (closed_at BETWEEN 0 AND 253402300799 AND closed_at = CAST(closed_at AS BIGINT) AND closed_at >= created_at AND closed_at <= updated_at)) IS TRUE`,
    ),
    check(
      "departments_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "departments_timestamps",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE`,
    ),
  ],
);

export const employeePersonnel = sqliteTable(
  "employee_personnel",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    birthDate: text("birth_date"),
    gender: text("gender"),
    address: text("address"),
    retireReason: text("retire_reason"),
    statutoryDetails: text("statutory_details"),
    anonymizedAt: integer("anonymized_at"),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "employee_personnel_tenant_id_employee_id", columns: [t.tenantId, t.employeeId] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "employee_personnel_birth_date",
      sql`(birth_date IS NULL OR (length(birth_date) BETWEEN 45 AND 100 AND substr(birth_date,1,3) = 'v1.' AND substr(birth_date,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE`,
    ),
    check(
      "employee_personnel_address",
      sql`(address IS NULL OR (length(address) BETWEEN 45 AND 1700 AND substr(address,1,3) = 'v1.' AND substr(address,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE`,
    ),
    check(
      "employee_personnel_statutory_details",
      sql`(statutory_details IS NULL OR (length(statutory_details) BETWEEN 45 AND 40000 AND substr(statutory_details,1,3) = 'v1.' AND substr(statutory_details,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE`,
    ),
    check("employee_personnel_gender", sql`(gender IS NULL OR (gender IN ('female', 'male', 'unspecified'))) IS TRUE`),
    check(
      "employee_personnel_retire_reason",
      sql`(retire_reason IS NULL OR (length(retire_reason) BETWEEN 1 AND 200)) IS TRUE`,
    ),
    check(
      "employee_personnel_anonymized",
      sql`(anonymized_at IS NULL OR (anonymized_at BETWEEN 0 AND 253402300799 AND anonymized_at = CAST(anonymized_at AS BIGINT) AND anonymized_at <= updated_at AND birth_date IS NULL AND gender IS NULL AND address IS NULL AND retire_reason IS NULL AND statutory_details IS NULL)) IS TRUE`,
    ),
    check(
      "employee_personnel_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "employee_personnel_updated_at",
      sql`(updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const employmentHistories = sqliteTable(
  "employment_histories",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "employment_histories_tenant_id_employee_id", columns: [t.tenantId, t.employeeId] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "employment_histories_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "employment_histories_updated_at",
      sql`(updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const attendanceAssignmentHistories = sqliteTable(
  "attendance_assignment_histories",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "attendance_assignment_histories_tenant_id_employee_id", columns: [t.tenantId, t.employeeId] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "attendance_assignment_histories_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "attendance_assignment_histories_updated_at",
      sql`(updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const workRuleHistories = sqliteTable(
  "work_rule_histories",
  {
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "work_rule_histories_tenant_id_workplace_id", columns: [t.tenantId, t.workplaceId] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    check(
      "work_rule_histories_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "work_rule_histories_updated_at",
      sql`(updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const holidayCalendarHistories = sqliteTable(
  "holiday_calendar_histories",
  {
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "holiday_calendar_histories_tenant_id_workplace_id", columns: [t.tenantId, t.workplaceId] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    check(
      "holiday_calendar_histories_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "holiday_calendar_histories_updated_at",
      sql`(updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const employmentTerms = sqliteTable(
  "employment_terms",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    workplaceId: text("workplace_id").notNull(),
    departmentId: text("department_id"),
    jobTitle: text("job_title"),
    employmentType: text("employment_type").notNull(),
  },
  (t) => [
    primaryKey({
      name: "employment_terms_tenant_id_employee_id_effective_from",
      columns: [t.tenantId, t.employeeId, t.effectiveFrom],
    }),
    foreignKey({
      columns: [t.tenantId, t.employeeId],
      foreignColumns: [employmentHistories.tenantId, employmentHistories.employeeId],
    }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    foreignKey({ columns: [t.tenantId, t.departmentId], foreignColumns: [departments.tenantId, departments.id] }),
    check(
      "employment_terms_effective_from",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check("employment_terms_job_title", sql`(job_title IS NULL OR (length(job_title) BETWEEN 1 AND 100)) IS TRUE`),
    check(
      "employment_terms_employment_type",
      sql`(employment_type IN ('regular', 'fixed_term', 'part_time', 'other')) IS TRUE`,
    ),
  ],
);

export const workSystems = sqliteTable(
  "work_systems",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    name: text("name").notNull(),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("work_systems_tenant_id_id").on(t.tenantId, t.id),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    check(
      "work_systems_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("work_systems_name", sql`(length(name) BETWEEN 1 AND 100) IS TRUE`),
    check(
      "work_systems_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "work_systems_timestamps",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE`,
    ),
  ],
);

export const workSystemVersions = sqliteTable(
  "work_system_versions",
  {
    tenantId: text("tenant_id").notNull(),
    workSystemId: text("work_system_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    kind: text("kind").notNull(),
    start: integer("start"),
    end: integer("end"),
    breakSeconds: integer("break_seconds"),
    settlementMonths: integer("settlement_months"),
    frameBasis: text("frame_basis"),
    contractSeconds: integer("contract_seconds"),
    fixedWeekdays: text("fixed_weekdays"),
    flexStandardDaySeconds: integer("flex_standard_day_seconds"),
    flexOperationReview: text("flex_operation_review"),
  },
  (t) => [
    primaryKey({
      name: "work_system_versions_tenant_id_work_system_id_effective_from",
      columns: [t.tenantId, t.workSystemId, t.effectiveFrom],
    }),
    foreignKey({ columns: [t.tenantId, t.workSystemId], foreignColumns: [workSystems.tenantId, workSystems.id] }),
    check(
      "work_system_versions_effective_from",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "work_system_versions_fixed_weekdays",
      sql`(fixed_weekdays IS NULL OR (kind = 'fixed' AND json_valid(fixed_weekdays) AND json_type(fixed_weekdays) = 'array' AND json_array_length(fixed_weekdays) = 7)) IS TRUE`,
    ),
    check(
      "work_system_versions_flex_standard_day",
      sql`(flex_standard_day_seconds IS NULL OR (kind = 'flex' AND flex_standard_day_seconds BETWEEN 1 AND 86400 AND flex_standard_day_seconds = CAST(flex_standard_day_seconds AS BIGINT))) IS TRUE`,
    ),
    check(
      "work_system_versions_definition",
      sql`((kind = 'fixed' AND start IS NOT NULL AND "end" IS NOT NULL AND break_seconds IS NOT NULL AND start BETWEEN 0 AND 86399 AND start = CAST(start AS BIGINT) AND "end" BETWEEN 1 AND 172799 AND "end" = CAST("end" AS BIGINT) AND "end" > start AND "end" <= start + 86400 AND break_seconds BETWEEN 0 AND 86399 AND break_seconds = CAST(break_seconds AS BIGINT) AND break_seconds < "end" - start AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'monthly_variable' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'flex' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NOT NULL AND settlement_months BETWEEN 1 AND 3 AND settlement_months = CAST(settlement_months AS BIGINT) AND frame_basis IS NOT NULL AND frame_basis IN ('statutory', 'scheduled_days') AND (contract_seconds IS NULL OR (contract_seconds BETWEEN 1 AND 31622400 AND contract_seconds = CAST(contract_seconds AS BIGINT))))) IS TRUE`,
    ),
  ],
);

export const attendanceAssignments = sqliteTable(
  "attendance_assignments",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    workSystemId: text("work_system_id").notNull(),
    leaveGrantClass: text("leave_grant_class").notNull(),
    leaveGrantMethod: text("leave_grant_method").notNull(),
    grantMonthDay: text("grant_month_day"),
    weeklyWorkdays: integer("weekly_workdays"),
    annualWorkdays: integer("annual_workdays"),
    hourlyLeaveAgreement: text("hourly_leave_agreement"),
    weeklyContractSeconds: integer("weekly_contract_seconds"),
  },
  (t) => [
    primaryKey({
      name: "attendance_assignments_tenant_id_employee_id_effective_from",
      columns: [t.tenantId, t.employeeId, t.effectiveFrom],
    }),
    foreignKey({
      columns: [t.tenantId, t.employeeId],
      foreignColumns: [attendanceAssignmentHistories.tenantId, attendanceAssignmentHistories.employeeId],
    }),
    foreignKey({ columns: [t.tenantId, t.workSystemId], foreignColumns: [workSystems.tenantId, workSystems.id] }),
    check(
      "attendance_assignments_effective_from",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "attendance_assignments_class",
      sql`(leave_grant_class IN ('full', 'days1', 'days2', 'days3', 'days4')) IS TRUE`,
    ),
    check(
      "attendance_assignments_weekly_workdays",
      sql`(weekly_workdays IS NULL OR (weekly_workdays BETWEEN 1 AND 7 AND weekly_workdays = CAST(weekly_workdays AS BIGINT))) IS TRUE`,
    ),
    check(
      "attendance_assignments_proportional",
      sql`(leave_grant_class = 'full' OR (weekly_workdays IS NOT NULL AND weekly_workdays = CAST(substr(leave_grant_class,5,1) AS INTEGER)) OR (weekly_workdays IS NULL AND annual_workdays IS NOT NULL)) IS TRUE`,
    ),
    check(
      "attendance_assignments_annual_days",
      sql`(annual_workdays IS NULL OR (annual_workdays BETWEEN 1 AND 366 AND annual_workdays = CAST(annual_workdays AS BIGINT))) IS TRUE`,
    ),
    check(
      "attendance_assignments_weekly_seconds",
      sql`(weekly_contract_seconds IS NULL OR (weekly_contract_seconds BETWEEN 0 AND 604800 AND weekly_contract_seconds = CAST(weekly_contract_seconds AS BIGINT))) IS TRUE`,
    ),
    check(
      "attendance_assignments_hourly_agreement",
      sql`(hourly_leave_agreement IS NULL OR (json_valid(hourly_leave_agreement) AND json_type(hourly_leave_agreement) = 'object' AND json_type(hourly_leave_agreement, '$.reference') = 'text' AND length(json_extract(hourly_leave_agreement, '$.reference')) BETWEEN 1 AND 1000 AND json_type(hourly_leave_agreement, '$.yearStartMonthDay') = 'text' AND json_type(hourly_leave_agreement, '$.hoursPerDay') = 'integer' AND json_extract(hourly_leave_agreement, '$.hoursPerDay') BETWEEN 1 AND 24)) IS TRUE`,
    ),
    check(
      "attendance_assignments_method",
      sql`((leave_grant_method = 'hire_date' AND grant_month_day IS NULL) OR (leave_grant_method = 'fixed_date' AND grant_month_day IS NOT NULL AND length(grant_month_day) = 5 AND '2001-' || grant_month_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr('2001-' || grant_month_day,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END)) IS TRUE`,
    ),
  ],
);

export const workRules = sqliteTable(
  "work_rules",
  {
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    weekStart: integer("week_start").notNull(),
    closingDay: integer("closing_day").notNull(),
    autoDeductBreak: integer("auto_deduct_break").notNull(),
    legalHolidayKind: text("legal_holiday_kind").notNull(),
    legalHolidayDay: integer("legal_holiday_day"),
  },
  (t) => [
    primaryKey({
      name: "work_rules_tenant_id_workplace_id_effective_from",
      columns: [t.tenantId, t.workplaceId, t.effectiveFrom],
    }),
    foreignKey({
      columns: [t.tenantId, t.workplaceId],
      foreignColumns: [workRuleHistories.tenantId, workRuleHistories.workplaceId],
    }),
    check(
      "work_rules_effective_from",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "work_rules_week_start",
      sql`(week_start BETWEEN 0 AND 6 AND week_start = CAST(week_start AS BIGINT)) IS TRUE`,
    ),
    check(
      "work_rules_closing_day",
      sql`(closing_day BETWEEN 0 AND 28 AND closing_day = CAST(closing_day AS BIGINT)) IS TRUE`,
    ),
    check("work_rules_auto_deduct_break", sql`(auto_deduct_break IN (0,1)) IS TRUE`),
    check(
      "work_rules_legal_holiday",
      sql`((legal_holiday_kind = 'calendar' AND legal_holiday_day IS NULL) OR (legal_holiday_kind = 'weekday' AND legal_holiday_day IS NOT NULL AND legal_holiday_day BETWEEN 0 AND 6 AND legal_holiday_day = CAST(legal_holiday_day AS BIGINT))) IS TRUE`,
    ),
  ],
);

export const holidayCalendars = sqliteTable(
  "holiday_calendars",
  {
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    weekdays: integer("weekdays").notNull(),
    includeNationalHolidays: integer("include_national_holidays").notNull(),
  },
  (t) => [
    primaryKey({
      name: "holiday_calendars_tenant_id_workplace_id_effective_from",
      columns: [t.tenantId, t.workplaceId, t.effectiveFrom],
    }),
    foreignKey({
      columns: [t.tenantId, t.workplaceId],
      foreignColumns: [holidayCalendarHistories.tenantId, holidayCalendarHistories.workplaceId],
    }),
    check(
      "holiday_calendars_effective_from",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "holiday_calendars_weekdays",
      sql`(weekdays BETWEEN 0 AND 126 AND weekdays = CAST(weekdays AS BIGINT)) IS TRUE`,
    ),
    check("holiday_calendars_include_national_holidays", sql`(include_national_holidays IN (0,1)) IS TRUE`),
  ],
);

export const calendarOverrides = sqliteTable(
  "calendar_overrides",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    date: text("date").notNull(),
    kind: text("kind").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("calendar_overrides_tenant_id_workplace_id_date").on(t.tenantId, t.workplaceId, t.date),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    check(
      "calendar_overrides_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "calendar_overrides_date",
      sql`(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check("calendar_overrides_kind", sql`(kind IN ('holiday', 'workday', 'legal_holiday')) IS TRUE`),
    check(
      "calendar_overrides_created_at",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const shiftAssignments = sqliteTable(
  "shift_assignments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    date: text("date").notNull(),
    start: integer("start"),
    end: integer("end"),
    breakSeconds: integer("break_seconds"),
    supersededBy: text("superseded_by"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("shift_assignments_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("shift_assignments_link_key").on(t.tenantId, t.employeeId, t.date, t.id),
    // マイグレーションではこの FK を DEFERRABLE INITIALLY DEFERRED にする。
    // 古いシフトの置換済み更新 → 新しいシフトの追加、を同じ commit で行うため。
    foreignKey({
      name: "shift_assignments_replacement",
      columns: [t.tenantId, t.employeeId, t.date, t.supersededBy],
      foreignColumns: [t.tenantId, t.employeeId, t.date, t.id],
    }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "shift_assignments_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "shift_assignments_date",
      sql`(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "shift_assignments_schedule",
      sql`((start IS NULL AND "end" IS NULL AND break_seconds IS NULL) OR (start IS NOT NULL AND "end" IS NOT NULL AND break_seconds IS NOT NULL AND start BETWEEN 0 AND 86399 AND start = CAST(start AS BIGINT) AND "end" BETWEEN 1 AND 172799 AND "end" = CAST("end" AS BIGINT) AND "end" > start AND "end" <= start + 86400 AND break_seconds BETWEEN 0 AND 86399 AND break_seconds = CAST(break_seconds AS BIGINT) AND break_seconds < "end" - start)) IS TRUE`,
    ),
    check(
      "shift_assignments_superseded_by",
      sql`(superseded_by IS NULL OR (length(superseded_by) = 36 AND substr(superseded_by,9,1) = '-' AND substr(superseded_by,14,1) = '-' AND substr(superseded_by,19,1) = '-' AND substr(superseded_by,24,1) = '-' AND length(replace(superseded_by,'-','')) = 32 AND replace(superseded_by,'-','') NOT GLOB '*[^0-9a-f]*' AND superseded_by <> id)) IS TRUE`,
    ),
    check(
      "shift_assignments_created_at",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE`,
    ),
    uniqueIndex("shift_assignments_current")
      .on(t.tenantId, t.employeeId, t.date)
      .where(sql`superseded_by IS NULL`),
  ],
);

export const requests = sqliteTable(
  "requests",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    requestedBy: text("requested_by").notNull(),
    type: text("type").notNull(),
    date: text("date").notNull(),
    leaveUnit: text("leave_unit"),
    leaveHours: integer("leave_hours"),
    reason: text("reason"),
    status: text("status").notNull(),
    requiredSteps: integer("required_steps").notNull(),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("requests_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("requests_tenant_id_employee_id_id").on(t.tenantId, t.employeeId, t.id),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "requests_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "requests_requested_by",
      sql`(length(requested_by) = 36 AND substr(requested_by,9,1) = '-' AND substr(requested_by,14,1) = '-' AND substr(requested_by,19,1) = '-' AND substr(requested_by,24,1) = '-' AND length(replace(requested_by,'-','')) = 32 AND replace(requested_by,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "requests_date",
      sql`(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check("requests_type", sql`(type IN ('punch_correction', 'leave', 'break_waiver')) IS TRUE`),
    check("requests_reason", sql`(reason IS NULL OR (length(reason) BETWEEN 1 AND 500)) IS TRUE`),
    check("requests_status", sql`(status IN ('pending', 'approved', 'rejected', 'withdrawn')) IS TRUE`),
    check(
      "requests_required_steps",
      sql`(required_steps BETWEEN 1 AND 5 AND required_steps = CAST(required_steps AS BIGINT)) IS TRUE`,
    ),
    check(
      "requests_payload",
      sql`((type <> 'leave' AND leave_unit IS NULL AND leave_hours IS NULL) OR (type = 'leave' AND leave_unit IS NOT NULL AND ((leave_unit IN ('day','half') AND leave_hours IS NULL) OR (leave_unit = 'hours' AND leave_hours IS NOT NULL AND leave_hours BETWEEN 1 AND 23 AND leave_hours = CAST(leave_hours AS BIGINT))))) IS TRUE`,
    ),
    check(
      "requests_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "requests_timestamps",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE`,
    ),
  ],
);

export const requestCorrections = sqliteTable(
  "request_corrections",
  {
    tenantId: text("tenant_id").notNull(),
    requestId: text("request_id").notNull(),
    seq: integer("seq").notNull(),
    targetId: text("target_id"),
    kind: text("kind").notNull(),
    at: integer("at"),
  },
  (t) => [
    primaryKey({ name: "request_corrections_tenant_id_request_id_seq", columns: [t.tenantId, t.requestId, t.seq] }),
    uniqueIndex("request_corrections_tenant_id_request_id_target_id").on(t.tenantId, t.requestId, t.targetId),
    foreignKey({ columns: [t.tenantId, t.requestId], foreignColumns: [requests.tenantId, requests.id] }),
    check("request_corrections_seq", sql`(seq BETWEEN 1 AND 20 AND seq = CAST(seq AS BIGINT)) IS TRUE`),
    check(
      "request_corrections_target",
      sql`(target_id IS NULL OR (length(target_id) = 36 AND substr(target_id,9,1) = '-' AND substr(target_id,14,1) = '-' AND substr(target_id,19,1) = '-' AND substr(target_id,24,1) = '-' AND length(replace(target_id,'-','')) = 32 AND replace(target_id,'-','') NOT GLOB '*[^0-9a-f]*')) IS TRUE`,
    ),
    check("request_corrections_kind", sql`(kind IN ('clock_in', 'clock_out', 'break_start', 'break_end')) IS TRUE`),
    check(
      "request_corrections_at",
      sql`(at IS NULL OR (at BETWEEN 0 AND 253402300799 AND at = CAST(at AS BIGINT))) IS TRUE`,
    ),
    check("request_corrections_item", sql`(target_id IS NOT NULL OR at IS NOT NULL) IS TRUE`),
  ],
);

export const requestDecisions = sqliteTable(
  "request_decisions",
  {
    tenantId: text("tenant_id").notNull(),
    requestId: text("request_id").notNull(),
    step: integer("step").notNull(),
    decidedBy: text("decided_by").notNull(),
    decision: text("decision").notNull(),
    comment: text("comment"),
    decidedAt: integer("decided_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "request_decisions_tenant_id_request_id_step", columns: [t.tenantId, t.requestId, t.step] }),
    uniqueIndex("request_decisions_tenant_id_request_id_decided_by").on(t.tenantId, t.requestId, t.decidedBy),
    foreignKey({ columns: [t.tenantId, t.requestId], foreignColumns: [requests.tenantId, requests.id] }),
    check("request_decisions_step", sql`(step BETWEEN 1 AND 5 AND step = CAST(step AS BIGINT)) IS TRUE`),
    check(
      "request_decisions_decided_by",
      sql`(length(decided_by) = 36 AND substr(decided_by,9,1) = '-' AND substr(decided_by,14,1) = '-' AND substr(decided_by,19,1) = '-' AND substr(decided_by,24,1) = '-' AND length(replace(decided_by,'-','')) = 32 AND replace(decided_by,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("request_decisions_decision", sql`(decision IN ('approve', 'reject')) IS TRUE`),
    check("request_decisions_comment", sql`(comment IS NULL OR (length(comment) BETWEEN 1 AND 500)) IS TRUE`),
    check(
      "request_decisions_decided_at",
      sql`(decided_at BETWEEN 0 AND 253402300799 AND decided_at = CAST(decided_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const punchEvents = sqliteTable(
  "punch_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    kind: text("kind").notNull(),
    occurredAt: integer("occurred_at").notNull(),
    recordedAt: integer("recorded_at").notNull(),
    source: text("source").notNull(),
    supersedesId: text("supersedes_id"),
    voided: integer("voided").notNull(),
    requestId: text("request_id"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    lat: real("lat"),
    lng: real("lng"),
  },
  (t) => [
    uniqueIndex("punch_events_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("punch_events_tenant_id_employee_id_id").on(t.tenantId, t.employeeId, t.id),
    uniqueIndex("punch_events_tenant_id_supersedes_id").on(t.tenantId, t.supersedesId),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({
      columns: [t.tenantId, t.employeeId, t.supersedesId],
      foreignColumns: [t.tenantId, t.employeeId, t.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.employeeId, t.requestId],
      foreignColumns: [requests.tenantId, requests.employeeId, requests.id],
    }),
    check(
      "punch_events_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("punch_events_kind", sql`(kind IN ('clock_in', 'clock_out', 'break_start', 'break_end')) IS TRUE`),
    check("punch_events_source", sql`(source IN ('web', 'mobile', 'api', 'correction')) IS TRUE`),
    check(
      "punch_events_occurred_at",
      sql`(occurred_at BETWEEN 0 AND 253402300799 AND occurred_at = CAST(occurred_at AS BIGINT)) IS TRUE`,
    ),
    check(
      "punch_events_recorded_at",
      sql`(recorded_at BETWEEN 0 AND 253402300799 AND recorded_at = CAST(recorded_at AS BIGINT)) IS TRUE`,
    ),
    check("punch_events_future", sql`(occurred_at <= recorded_at + 300) IS TRUE`),
    check("punch_events_voided", sql`(voided IN (0,1)) IS TRUE`),
    check(
      "punch_events_correction",
      sql`((source = 'correction' AND request_id IS NOT NULL) OR (source <> 'correction' AND request_id IS NULL AND supersedes_id IS NULL AND voided = 0)) IS TRUE`,
    ),
    check("punch_events_void_target", sql`(voided = 0 OR supersedes_id IS NOT NULL) IS TRUE`),
    check("punch_events_supersedes", sql`(supersedes_id IS NULL OR (supersedes_id <> id)) IS TRUE`),
    check(
      "punch_events_ip",
      sql`(ip IS NULL OR (length(ip) BETWEEN 2 AND 45 AND ip NOT GLOB '*[^0-9a-f:.]*')) IS TRUE`,
    ),
    check("punch_events_user_agent", sql`(user_agent IS NULL OR (length(user_agent) BETWEEN 1 AND 512)) IS TRUE`),
    check(
      "punch_events_location",
      sql`((lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)) IS TRUE`,
    ),
    index("punch_events_employee_time").on(t.tenantId, t.employeeId, t.occurredAt),
  ],
);

export const leaveGrants = sqliteTable(
  "leave_grants",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    date: text("date").notNull(),
    days: real("days").notNull(),
    expiresOn: text("expires_on").notNull(),
    source: text("source").notNull(),
    attended: integer("attended"),
    workdays: integer("workdays"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("leave_grants_tenant_id_employee_id_date").on(t.tenantId, t.employeeId, t.date),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "leave_grants_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "leave_grants_date",
      sql`(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "leave_grants_expires_on",
      sql`(expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(expires_on,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(expires_on,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(expires_on,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(expires_on,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(expires_on,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(expires_on,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(expires_on,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(expires_on,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END AND expires_on > date) IS TRUE`,
    ),
    check("leave_grants_days", sql`(days BETWEEN 0.5 AND 40 AND days * 2 = CAST(days * 2 AS INTEGER)) IS TRUE`),
    check("leave_grants_source", sql`(source IN ('statutory', 'manual', 'proposal')) IS TRUE`),
    check(
      "leave_grants_attendance",
      sql`((attended IS NULL AND workdays IS NULL) OR (attended IS NOT NULL AND workdays IS NOT NULL AND workdays BETWEEN 0 AND 400 AND workdays = CAST(workdays AS BIGINT) AND attended BETWEEN 0 AND 400 AND attended = CAST(attended AS BIGINT) AND attended <= workdays)) IS TRUE`,
    ),
    check(
      "leave_grants_created_at",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const leaveUsages = sqliteTable(
  "leave_usages",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    date: text("date").notNull(),
    unit: text("unit").notNull(),
    hours: integer("hours"),
    origin: text("origin").notNull(),
    requestId: text("request_id"),
    cancelledAt: integer("cancelled_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("leave_usages_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("leave_usages_request")
      .on(t.tenantId, t.requestId)
      .where(sql`request_id IS NOT NULL`),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({
      columns: [t.tenantId, t.employeeId, t.requestId],
      foreignColumns: [requests.tenantId, requests.employeeId, requests.id],
    }),
    check(
      "leave_usages_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "leave_usages_date",
      sql`(date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "leave_usages_hours",
      sql`((unit IN ('day','half') AND hours IS NULL) OR (unit = 'hours' AND hours IS NOT NULL AND hours BETWEEN 1 AND 23 AND hours = CAST(hours AS BIGINT))) IS TRUE`,
    ),
    check(
      "leave_usages_origin",
      sql`((origin = 'request' AND request_id IS NOT NULL) OR (origin IN ('planned','designated') AND request_id IS NULL)) IS TRUE`,
    ),
    check(
      "leave_usages_cancelled_at",
      sql`(cancelled_at IS NULL OR (cancelled_at BETWEEN 0 AND 253402300799 AND cancelled_at = CAST(cancelled_at AS BIGINT) AND cancelled_at >= created_at)) IS TRUE`,
    ),
    check(
      "leave_usages_created_at",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const closingPeriods = sqliteTable(
  "closing_periods",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    period: text("period").notNull(),
    version: integer("version").notNull(),
  },
  (t) => [
    uniqueIndex("closing_periods_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("closing_periods_tenant_id_workplace_id_period").on(t.tenantId, t.workplaceId, t.period),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    check(
      "closing_periods_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "closing_periods_period",
      sql`(period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr(period,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period,6,2) AS INTEGER) BETWEEN 1 AND 12) IS TRUE`,
    ),
    check(
      "closing_periods_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const closingEvents = sqliteTable(
  "closing_events",
  {
    tenantId: text("tenant_id").notNull(),
    closingPeriodId: text("closing_period_id").notNull(),
    seq: integer("seq").notNull(),
    event: text("event").notNull(),
    actor: text("actor").notNull(),
    reason: text("reason"),
    occurredAt: integer("occurred_at").notNull(),
  },
  (t) => [
    primaryKey({
      name: "closing_events_tenant_id_closing_period_id_seq",
      columns: [t.tenantId, t.closingPeriodId, t.seq],
    }),
    foreignKey({
      columns: [t.tenantId, t.closingPeriodId],
      foreignColumns: [closingPeriods.tenantId, closingPeriods.id],
    }),
    check("closing_events_seq", sql`(seq BETWEEN 1 AND 200 AND seq = CAST(seq AS BIGINT)) IS TRUE`),
    check(
      "closing_events_event",
      sql`((event = 'close' AND seq % 2 = 1 AND reason IS NULL) OR (event = 'reopen' AND seq % 2 = 0 AND reason IS NOT NULL)) IS TRUE`,
    ),
    check(
      "closing_events_actor",
      sql`(length(actor) = 36 AND substr(actor,9,1) = '-' AND substr(actor,14,1) = '-' AND substr(actor,19,1) = '-' AND substr(actor,24,1) = '-' AND length(replace(actor,'-','')) = 32 AND replace(actor,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check("closing_events_reason", sql`(reason IS NULL OR (length(reason) BETWEEN 1 AND 500)) IS TRUE`),
    check(
      "closing_events_occurred_at",
      sql`(occurred_at BETWEEN 0 AND 253402300799 AND occurred_at = CAST(occurred_at AS BIGINT)) IS TRUE`,
    ),
  ],
);

export const closingResults = sqliteTable(
  "closing_results",
  {
    tenantId: text("tenant_id").notNull(),
    closingPeriodId: text("closing_period_id").notNull(),
    closingSeq: integer("closing_seq").notNull(),
    employeeId: text("employee_id").notNull(),
    totals: text("totals").notNull(),
    engineVersion: text("engine_version").notNull(),
  },
  (t) => [
    primaryKey({
      name: "closing_results_tenant_id_closing_period_id_closing_seq_employee_id",
      columns: [t.tenantId, t.closingPeriodId, t.closingSeq, t.employeeId],
    }),
    foreignKey({
      columns: [t.tenantId, t.closingPeriodId, t.closingSeq],
      foreignColumns: [closingEvents.tenantId, closingEvents.closingPeriodId, closingEvents.seq],
    }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "closing_results_closing_seq",
      sql`(closing_seq BETWEEN 1 AND 200 AND closing_seq = CAST(closing_seq AS BIGINT) AND closing_seq % 2 = 1) IS TRUE`,
    ),
    check(
      "closing_results_totals",
      sql`(json_valid(totals) AND json_type(totals) = 'object' AND json_type(totals, '$.workedSeconds') = 'integer' AND json_extract(totals, '$.workedSeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.statutorySeconds') = 'integer' AND json_extract(totals, '$.statutorySeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.withinScheduledSeconds') = 'integer' AND json_extract(totals, '$.withinScheduledSeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.extraWithinStatutorySeconds') = 'integer' AND json_extract(totals, '$.extraWithinStatutorySeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.overtimeSeconds') = 'integer' AND json_extract(totals, '$.overtimeSeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.overtimeOver60hSeconds') = 'integer' AND json_extract(totals, '$.overtimeOver60hSeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.lateNightSeconds') = 'integer' AND json_extract(totals, '$.lateNightSeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.legalHolidaySeconds') = 'integer' AND json_extract(totals, '$.legalHolidaySeconds') BETWEEN 0 AND 31622400 AND json_type(totals, '$.paidLeaveSeconds') = 'integer' AND json_extract(totals, '$.paidLeaveSeconds') BETWEEN 0 AND 31622400 AND json_extract(totals, '$.overtimeOver60hSeconds') <= json_extract(totals, '$.overtimeSeconds') AND json_extract(totals, '$.legalHolidaySeconds') <= json_extract(totals, '$.workedSeconds')) IS TRUE`,
    ),
    check(
      "closing_results_engine_version",
      sql`(length(engine_version) BETWEEN 1 AND 32 AND engine_version NOT GLOB '*[^0-9A-Za-z.+-]*') IS TRUE`,
    ),
  ],
);

export const agreements36 = sqliteTable(
  "agreements36",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    periodStart: text("period_start").notNull(),
    generalMonthly: integer("general_monthly").notNull(),
    generalAnnual: integer("general_annual").notNull(),
    specialMonthly: integer("special_monthly"),
    specialAnnual: integer("special_annual"),
    specialMaxMonths: integer("special_max_months"),
    yearlyVariable: integer("yearly_variable").notNull(),
    filedOn: text("filed_on"),
    version: integer("version").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("agreements36_tenant_id_id").on(t.tenantId, t.id),
    uniqueIndex("agreements36_tenant_id_workplace_id_period_start").on(t.tenantId, t.workplaceId, t.periodStart),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    check(
      "agreements36_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "agreements36_period_start",
      sql`(period_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "agreements36_general",
      sql`(general_monthly BETWEEN 1 AND 2678400 AND general_monthly = CAST(general_monthly AS BIGINT) AND general_annual BETWEEN 1 AND 31622400 AND general_annual = CAST(general_annual AS BIGINT) AND general_monthly <= general_annual) IS TRUE`,
    ),
    check(
      "agreements36_special",
      sql`((special_monthly IS NULL AND special_annual IS NULL AND special_max_months IS NULL) OR (special_monthly IS NOT NULL AND special_annual IS NOT NULL AND special_max_months IS NOT NULL AND special_monthly BETWEEN 1 AND 2678400 AND special_monthly = CAST(special_monthly AS BIGINT) AND special_monthly > general_monthly AND special_annual BETWEEN 1 AND 31622400 AND special_annual = CAST(special_annual AS BIGINT) AND special_annual >= general_annual AND special_max_months BETWEEN 0 AND 12 AND special_max_months = CAST(special_max_months AS BIGINT))) IS TRUE`,
    ),
    check("agreements36_yearly_variable", sql`(yearly_variable IN (0,1)) IS TRUE`),
    check(
      "agreements36_filed_on",
      sql`(filed_on IS NULL OR (filed_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(filed_on,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(filed_on,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(filed_on,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(filed_on,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(filed_on,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(filed_on,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(filed_on,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(filed_on,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END AND filed_on < (CAST(CAST(substr(period_start,1,4) AS INTEGER) + 1 AS TEXT) || '-' || CASE WHEN substr(period_start,6) = '02-29' THEN '02-28' ELSE substr(period_start,6) END))) IS TRUE`,
    ),
    check(
      "agreements36_version",
      sql`(version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE`,
    ),
    check(
      "agreements36_timestamps",
      sql`(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE`,
    ),
  ],
);

export const agreement36Findings = sqliteTable(
  "agreement36_findings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    agreementId: text("agreement_id").notNull(),
    employeeId: text("employee_id").notNull(),
    periodStart: text("period_start").notNull(),
    code: text("code").notNull(),
    severity: text("severity").notNull(),
    detectedAt: integer("detected_at").notNull(),
    notifiedAt: integer("notified_at"),
  },
  (t) => [
    uniqueIndex("agreement36_findings_dedupe").on(t.tenantId, t.agreementId, t.employeeId, t.periodStart, t.code),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    foreignKey({ columns: [t.tenantId, t.agreementId], foreignColumns: [agreements36.tenantId, agreements36.id] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check(
      "agreement36_findings_id",
      sql`(length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "agreement36_findings_period_start",
      sql`(period_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE`,
    ),
    check(
      "agreement36_findings_code",
      sql`(code IN ('agreement_general_exceeds_law', 'agreement_special_exceeds_law', 'monthly_over_agreement', 'annual_over_agreement', 'months_over_general_exceeded', 'monthly_with_holiday_over_agreement', 'law_monthly_100h', 'law_multi_month_average_80h', 'law_annual_720h', 'approaching_monthly', 'approaching_annual', 'projected_monthly_over', 'history_incomplete')) IS TRUE`,
    ),
    check("agreement36_findings_severity", sql`(severity IN ('violation', 'warning')) IS TRUE`),
    check(
      "agreement36_findings_detected_at",
      sql`(detected_at BETWEEN 0 AND 253402300799 AND detected_at = CAST(detected_at AS BIGINT)) IS TRUE`,
    ),
    check(
      "agreement36_findings_notified_at",
      sql`(notified_at IS NULL OR (notified_at BETWEEN 0 AND 253402300799 AND notified_at = CAST(notified_at AS BIGINT) AND notified_at >= detected_at)) IS TRUE`,
    ),
  ],
);
