import type { AttendanceUnitOfWork } from "@kumibase/attendance-application";
import * as A from "@kumibase/attendance-domain";
import { CalendarDate, EffectiveHistory, type HistoryEntry, Version } from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import {
  additions,
  appendFutureSetting,
  correctedRow,
  historyRows,
  insert,
  read,
  remember,
  type RepositoryContext,
  type Values,
  updateVersion,
} from "./repository-context.ts";
import { bool, num, numOrNull, str, strOrNull, ts } from "./row.ts";

type Repositories = Pick<
  AttendanceUnitOfWork,
  "workSystems" | "attendanceAssignments" | "workRules" | "holidayCalendars"
>;
export const schedule = (r: Row): A.DaySchedule | null =>
  r.start === null
    ? null
    : A.DaySchedule.of({ start: num(r, "start"), end: num(r, "end"), breakSeconds: num(r, "break_seconds") });
export const scheduleValues = (s: A.DaySchedule | null): Values => ({
  start: s?.start ?? null,
  end: s?.end ?? null,
  break_seconds: s?.breakSeconds ?? null,
});
function definition(r: Row): A.WorkSystemDefinition {
  const months = numOrNull(r, "settlement_months"),
    contract = numOrNull(r, "contract_seconds");
  return A.WorkSystemDefinition.reconstitute({
    kind: A.WorkSystemKind.of(str(r, "kind")),
    schedule: schedule(r),
    fixedWeekdays: A.WorkSystemDefinition.parseFixedWeekdays(strOrNull(r, "fixed_weekdays")),
    flex:
      months === null
        ? null
        : {
            ...(strOrNull(r, "flex_operation_review") === null
              ? {}
              : { operationReview: A.flexOperationReview(JSON.parse(str(r, "flex_operation_review"))) }),
            settlementMonths: A.SettlementMonths.of(months),
            frameBasis: A.FlexFrameBasis.of(str(r, "frame_basis")),
            contractSeconds: contract === null ? null : A.WorkDuration.ofSeconds(contract),
            ...(numOrNull(r, "flex_standard_day_seconds") === null
              ? {}
              : { standardDaySeconds: A.WorkDuration.ofSeconds(num(r, "flex_standard_day_seconds")) }),
          },
  });
}
const systemRows = (s: A.WorkSystem): Values[] =>
  s.history.entries.map((e) => ({
    tenant_id: s.tenantId.value,
    work_system_id: s.id.value,
    effective_from: e.effectiveFrom.value,
    kind: e.value.kind.value,
    ...scheduleValues(e.value.schedule),
    settlement_months: e.value.flex?.settlementMonths.value ?? null,
    frame_basis: e.value.flex?.frameBasis.value ?? null,
    contract_seconds: e.value.flex?.contractSeconds?.seconds ?? null,
    fixed_weekdays: e.value.fixedWeekdays
      ? JSON.stringify(e.value.fixedWeekdays.map((d) => ({ day: d.day, schedule: d.schedule?.engine ?? null })))
      : null,
    flex_standard_day_seconds: e.value.flex?.standardDaySeconds?.seconds ?? null,
    flex_operation_review: e.value.flex?.operationReview ? JSON.stringify(e.value.flex.operationReview) : null,
  }));
const assignmentRows = (a: A.AttendanceAssignment): Values[] =>
  a.history.entries.map((e) => ({
    tenant_id: a.tenantId.value,
    employee_id: a.employeeId.value,
    effective_from: e.effectiveFrom.value,
    work_system_id: e.value.workSystemId.value,
    leave_grant_class: e.value.leaveGrantClass.value,
    leave_grant_method: e.value.leaveGrantMethod.kind,
    grant_month_day: e.value.leaveGrantMethod.monthDay,
    weekly_workdays: e.value.weeklyWorkdays?.value ?? null,
    annual_workdays: e.value.annualWorkdays,
    weekly_contract_seconds: e.value.weeklyContractSeconds,
    hourly_leave_agreement: e.value.hourlyLeaveAgreement ? JSON.stringify(e.value.hourlyLeaveAgreement) : null,
  }));
const ruleRows = (a: A.WorkRule): Values[] =>
  a.history.entries.map((e) => ({
    tenant_id: a.tenantId.value,
    workplace_id: a.workplaceId.value,
    effective_from: e.effectiveFrom.value,
    week_start: e.value.weekStart.value,
    closing_day: e.value.closingDay.value,
    auto_deduct_break: Number(e.value.autoDeductBreak),
    legal_holiday_kind: e.value.legalHoliday.kind,
    legal_holiday_day: e.value.legalHoliday.day?.value ?? null,
  }));
const calendarRows = (a: A.HolidayCalendar): Values[] =>
  a.history.entries.map((e) => ({
    tenant_id: a.tenantId.value,
    workplace_id: a.workplaceId.value,
    effective_from: e.effectiveFrom.value,
    weekdays: e.value.holidayWeekdays.values.reduce<number>((mask, d) => mask + (1 << d), 0),
    include_national_holidays: Number(e.value.includeNationalHolidays),
  }));
const history = <T>(rows: Row[], convert: (r: Row) => T) =>
  EffectiveHistory.of(
    rows.map((r): HistoryEntry<T> => ({ effectiveFrom: CalendarDate.of(str(r, "effective_from")), value: convert(r) })),
  );

export function attendanceHistoryRepositories(c: RepositoryContext): Repositories {
  const toSystem = (rows: Row[], tenant: A.WorkSystem["tenantId"]): A.WorkSystem => {
    const r = rows[0]!;
    const s = A.WorkSystem.reconstitute({
      id: A.WorkSystemId.of(str(r, "id")),
      tenantId: tenant,
      name: A.WorkSystemName.of(str(r, "name")),
      version: Version.of(num(r, "version")),
      createdAt: ts(r, "created_at"),
      updatedAt: ts(r, "updated_at"),
      history: history(rows, definition),
    });
    return remember(s, systemRows(s));
  };
  return {
    workSystems: {
      async findById(t, id) {
        const rows = await historyRows(c, t, "work_systems", "work_system_versions", "work_system_id", id.value, "id");
        return rows.length ? toSystem(rows, t) : null;
      },
      async listByTenant(t) {
        const headers = await read(c, t, "SELECT id FROM work_systems WHERE tenant_id = ? ORDER BY name, id", []);
        const systems: A.WorkSystem[] = [];
        for (const h of headers) {
          const rows = await historyRows(
            c,
            t,
            "work_systems",
            "work_system_versions",
            "work_system_id",
            str(h, "id"),
            "id",
          );
          if (rows.length) systems.push(toSystem(rows, t));
        }
        return systems;
      },
      add(s) {
        insert(c, s.tenantId, "work_systems", {
          id: s.id.value,
          tenant_id: s.tenantId.value,
          name: s.name.value,
          version: s.version.value,
          created_at: s.createdAt.value,
          updated_at: s.updatedAt.value,
        });
        for (const r of systemRows(s)) insert(c, s.tenantId, "work_system_versions", r);
      },
      update(s) {
        const rows = additions(s, systemRows(s));
        updateVersion(c, s.tenantId, "work_systems", { id: s.id.value }, s.version, {
          name: s.name.value,
          updated_at: s.updatedAt.value,
        });
        for (const r of rows)
          appendFutureSetting(
            c,
            s.tenantId,
            "work_system_versions",
            s.id.value,
            str(r, "effective_from"),
            r,
            s.updatedAt,
          );
      },
      correctFuture(s, target, meta) {
        const payload = correctedRow(s, systemRows(s), target);
        updateVersion(c, s.tenantId, "work_systems", { id: s.id.value }, s.version, {
          updated_at: s.updatedAt.value,
          name: s.name.value,
        });
        appendFutureSetting(c, s.tenantId, "work_system_versions", s.id.value, target.value, payload, meta.at, meta);
      },
    },
    attendanceAssignments: {
      async findByEmployee(t, id) {
        const rows = await historyRows(
          c,
          t,
          "attendance_assignment_histories",
          "attendance_assignments",
          "employee_id",
          id.value,
        );
        const r = rows[0];
        if (!r) return null;
        const a = A.AttendanceAssignment.reconstitute({
          employeeId: id,
          tenantId: t,
          version: Version.of(num(r, "version")),
          updatedAt: ts(r, "updated_at"),
          history: history(rows, (v) => {
            const weekly = numOrNull(v, "weekly_workdays");
            return A.AttendanceTerms.of({
              workSystemId: A.WorkSystemId.of(str(v, "work_system_id")),
              leaveGrantClass: A.LeaveGrantClass.of(str(v, "leave_grant_class")),
              leaveGrantMethod:
                str(v, "leave_grant_method") === "hire_date"
                  ? A.LeaveGrantMethod.hireDate()
                  : A.LeaveGrantMethod.fixedDate(str(v, "grant_month_day")),
              weeklyWorkdays: weekly === null ? null : A.WeeklyWorkdays.of(weekly),
              annualWorkdays: numOrNull(v, "annual_workdays"),
              weeklyContractSeconds: numOrNull(v, "weekly_contract_seconds"),
              hourlyLeaveAgreement:
                strOrNull(v, "hourly_leave_agreement") === null
                  ? null
                  : A.HourlyLeaveAgreement.parse(str(v, "hourly_leave_agreement")),
            });
          }),
        });
        return remember(a, assignmentRows(a));
      },
      add(a) {
        insert(c, a.tenantId, "attendance_assignment_histories", {
          tenant_id: a.tenantId.value,
          employee_id: a.employeeId.value,
          version: a.version.value,
          updated_at: a.updatedAt.value,
        });
        for (const r of assignmentRows(a)) insert(c, a.tenantId, "attendance_assignments", r);
      },
      update(a) {
        const rows = additions(a, assignmentRows(a));
        updateVersion(
          c,
          a.tenantId,
          "attendance_assignment_histories",
          { employee_id: a.employeeId.value },
          a.version,
          { updated_at: a.updatedAt.value },
        );
        for (const r of rows)
          appendFutureSetting(
            c,
            a.tenantId,
            "attendance_assignments",
            a.employeeId.value,
            str(r, "effective_from"),
            r,
            a.updatedAt,
          );
      },
      correctFuture(a, target, meta) {
        const payload = correctedRow(a, assignmentRows(a), target);
        updateVersion(
          c,
          a.tenantId,
          "attendance_assignment_histories",
          { employee_id: a.employeeId.value },
          a.version,
          { updated_at: a.updatedAt.value },
        );
        appendFutureSetting(
          c,
          a.tenantId,
          "attendance_assignments",
          a.employeeId.value,
          target.value,
          payload,
          meta.at,
          meta,
        );
      },
    },
    workRules: {
      async findByWorkplace(t, id) {
        const rows = await historyRows(c, t, "work_rule_histories", "work_rules", "workplace_id", id.value);
        const r = rows[0];
        if (!r) return null;
        const a = A.WorkRule.reconstitute({
          workplaceId: id,
          tenantId: t,
          version: Version.of(num(r, "version")),
          updatedAt: ts(r, "updated_at"),
          history: history(rows, (v) => ({
            weekStart: A.DayOfWeek.of(num(v, "week_start")),
            closingDay: A.ClosingDay.of(num(v, "closing_day")),
            autoDeductBreak: bool(v, "auto_deduct_break"),
            legalHoliday:
              str(v, "legal_holiday_kind") === "calendar"
                ? A.LegalHolidayRule.calendar()
                : A.LegalHolidayRule.weekday(A.DayOfWeek.of(num(v, "legal_holiday_day"))),
          })),
        });
        return remember(a, ruleRows(a));
      },
      add(a) {
        insert(c, a.tenantId, "work_rule_histories", {
          tenant_id: a.tenantId.value,
          workplace_id: a.workplaceId.value,
          version: a.version.value,
          updated_at: a.updatedAt.value,
        });
        for (const r of ruleRows(a)) insert(c, a.tenantId, "work_rules", r);
      },
      update(a) {
        const rows = additions(a, ruleRows(a));
        updateVersion(c, a.tenantId, "work_rule_histories", { workplace_id: a.workplaceId.value }, a.version, {
          updated_at: a.updatedAt.value,
        });
        for (const r of rows)
          appendFutureSetting(
            c,
            a.tenantId,
            "work_rules",
            a.workplaceId.value,
            str(r, "effective_from"),
            r,
            a.updatedAt,
          );
      },
      correctFuture(a, target, meta) {
        const payload = correctedRow(a, ruleRows(a), target);
        updateVersion(c, a.tenantId, "work_rule_histories", { workplace_id: a.workplaceId.value }, a.version, {
          updated_at: a.updatedAt.value,
        });
        appendFutureSetting(c, a.tenantId, "work_rules", a.workplaceId.value, target.value, payload, meta.at, meta);
      },
    },
    holidayCalendars: {
      async findByWorkplace(t, id) {
        const rows = await historyRows(
          c,
          t,
          "holiday_calendar_histories",
          "holiday_calendars",
          "workplace_id",
          id.value,
        );
        const r = rows[0];
        if (!r) return null;
        const a = A.HolidayCalendar.reconstitute({
          workplaceId: id,
          tenantId: t,
          version: Version.of(num(r, "version")),
          updatedAt: ts(r, "updated_at"),
          history: history(rows, (v) =>
            A.HolidayPattern.of(
              A.DaysOfWeek.of([0, 1, 2, 3, 4, 5, 6].filter((d) => (num(v, "weekdays") & (1 << d)) !== 0)),
              bool(v, "include_national_holidays"),
            ),
          ),
        });
        return remember(a, calendarRows(a));
      },
      add(a) {
        insert(c, a.tenantId, "holiday_calendar_histories", {
          tenant_id: a.tenantId.value,
          workplace_id: a.workplaceId.value,
          version: a.version.value,
          updated_at: a.updatedAt.value,
        });
        for (const r of calendarRows(a)) insert(c, a.tenantId, "holiday_calendars", r);
      },
      update(a) {
        const rows = additions(a, calendarRows(a));
        updateVersion(c, a.tenantId, "holiday_calendar_histories", { workplace_id: a.workplaceId.value }, a.version, {
          updated_at: a.updatedAt.value,
        });
        for (const r of rows)
          appendFutureSetting(
            c,
            a.tenantId,
            "holiday_calendars",
            a.workplaceId.value,
            str(r, "effective_from"),
            r,
            a.updatedAt,
          );
      },
      correctFuture(a, target, meta) {
        const payload = correctedRow(a, calendarRows(a), target);
        updateVersion(c, a.tenantId, "holiday_calendar_histories", { workplace_id: a.workplaceId.value }, a.version, {
          updated_at: a.updatedAt.value,
        });
        appendFutureSetting(
          c,
          a.tenantId,
          "holiday_calendars",
          a.workplaceId.value,
          target.value,
          payload,
          meta.at,
          meta,
        );
      },
    },
  };
}
