import * as A from "@kumibase/attendance-domain";
import {
  forecastFlexMonth,
  type CalculationResult,
  type FlexForecastDay,
  type FlexForecastPlan,
} from "@kumibase/attendance-engine";
import { eachDate, overlapWithAll, startOfLocalDay } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { flexAbsenceConditions } from "./flex-absence-conditions.ts";
import { createFlexForecastSummary, type FlexForecastContext } from "./flex-forecast-summary.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";

export function createFlexForecastService(
  deps: AttendanceDeps,
  reports: (
    actor: Actor,
    input: ReportInput,
    cutoff?: number,
    capture?: Map<string, CalculationResult>,
  ) => Promise<MonthlyAttendance>,
) {
  const service = {
    async evaluate(
      actor: Actor,
      input: ReportInput & { plans?: readonly FlexForecastPlan[] },
      context?: FlexForecastContext,
    ) {
      const id = P.EmployeeId.of(input.employeeId);
      actor.membership.authorize("attendance.view", { employeeId: id });
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      const revision = await tx.revision.read(t);
      const workplace = context?.workplace ?? (await tx.workplaces.findById(t, P.WorkplaceId.of(input.workplaceId)));
      const employee = context?.employee ?? (await tx.employees.findById(t, id));
      if (!workplace || !employee) throw new P.NotFoundError("employee_not_found");
      const now = deps.clock.now(),
        today = P.CalendarDate.of(deps.time.dateAt(now, workplace.timeZone.value));
      const rule = context?.rule ?? (await tx.workRules.findByWorkplace(t, workplace.id));
      const calendar = await tx.holidayCalendars.findByWorkplace(t, workplace.id);
      const month = A.PayrollMonth.of(input.month);
      const terms = rule?.termsOn(P.CalendarDate.of(`${month.value}-01`));
      if (!rule || !calendar || !terms) throw new P.ConflictError("calendar_not_configured");
      const period = month.period(terms.closingDay);

      const assignment = context?.assignment ?? (await tx.attendanceAssignments.findByEmployee(t, id));
      const employment = await tx.employmentHistories.findByEmployee(t, id);
      if (!employment) throw new P.ConflictError("employment_not_configured");
      const ownedPeriods = workplaceEmploymentPeriods(employee, employment, workplace.id).filter(
        (span) => span.start <= period.end.value && span.end >= period.start.value,
      );
      if (ownedPeriods.length !== 1) throw new P.ConflictError("workplace_multiple_segments_require_review");
      const owned = ownedPeriods[0]!;
      const reference = P.CalendarDate.of(owned.start > period.start.value ? owned.start : period.start.value);
      const assigned = assignment?.termsOn(reference);
      const system = context?.system ?? (assigned ? await tx.workSystems.findById(t, assigned.workSystemId) : null);
      const definition = system?.definitionOn(reference);
      if (!definition || definition.kind.value !== "flex") throw new P.ValidationError("flex_forecast_not_flex");
      A.requireOperationalWorkplace(workplace);
      A.requireOperationalRule(terms);
      A.requireOperationalSystem(definition);
      const flex = definition.flex!;
      const assignmentStart = assignment!.history.entries.findLast(
        (e) => !e.effectiveFrom.isAfter(reference),
      )!.effectiveFrom;
      const systemStart = system!.history.entries.findLast((e) => !e.effectiveFrom.isAfter(reference))!.effectiveFrom;
      const fallback = A.PayrollMonth.containing(
        assignmentStart.isAfter(systemStart) ? assignmentStart : systemStart,
        terms.closingDay,
      ).period(terms.closingDay).start;
      const window = A.flexSettlementWindow(
        flex,
        month,
        terms.closingDay,
        fallback,
        P.CalendarDate.of(owned.start),
        owned.end === "9999-12-31" ? null : P.CalendarDate.of(owned.end),
      );
      if (today.isBefore(window.period.start) || today.isBefore(employee.hireDate))
        throw new P.ConflictError("flex_forecast_period_not_started");
      const usages = (await tx.leaveUsages.listByEmployee(t, id)).filter((u) => u.isActive);
      const absences = (await tx.absences.listByEmployee(t, id)).filter((a) => a.isActive);
      const protection = await tx.workProtections.latest(t, id);
      const profiles = await tx.flexPeriodConditions.listLatest(t, id);
      const offset = deps.time.offsetAt(now, workplace.timeZone.value);
      const standard = flex.standardDaySeconds!.seconds;
      const days: (FlexForecastDay & { recordedSeconds: number; missingRecord: boolean })[] = [];
      const monthlyFrames = [];
      let legalFrameSeconds = 0,
        contractSeconds = 0,
        provisional = false;
      const firstMonth = A.PayrollMonth.containing(window.activeStart, terms.closingDay);
      const captured = new Map<string, CalculationResult>();
      await reports(
        actor,
        { ...input, month: A.shiftPayrollMonth(firstMonth, window.activeMonths - 1).value },
        now,
        captured,
      );
      for (let index = 0; index < window.activeMonths; index++) {
        const current = A.shiftPayrollMonth(firstMonth, index);
        const range = current.period(terms.closingDay);
        const profile =
          profiles.find((p) => p.workplaceId.equals(workplace.id) && p.month === current.value)?.conditions ?? null;
        A.requireFlexForecastPeriod(definition, {
          start: range.start.value,
          end: range.end.value,
          hireDate: employee.hireDate.value,
          retireDate: employee.retireDate?.value ?? null,
          contractReviewed: profile !== null,
        });
        const report = captured.get(current.value) ?? (await reports(actor, { ...input, month: current.value }, now));
        if (!report.flex) throw new P.ValidationError("flex_forecast_not_flex");
        const uncertain = report.warnings.filter(
          (warning) => warning.code !== "insufficient_break" && warning.code !== "missing_work_record",
        );
        if (uncertain.length) throw new P.ConflictError("flex_forecast_incomplete_records");
        provisional ||= report.warnings.some((warning) => warning.code === "missing_work_record");
        legalFrameSeconds += report.flex.legalFrameSeconds;
        contractSeconds += report.flex.contractSeconds;
        monthlyFrames.push({
          start: range.start.value,
          end: range.end.value,
          averageFrameSeconds: Math.floor((50 * 3600 * eachDate(range.start.value, range.end.value).length) / 7),
        });
        const workCalendar = new A.WorkCalendar(
          rule,
          calendar,
          await tx.calendarOverrides.listByWorkplace(t, workplace.id, range.start, range.end),
          deps.holidays,
        );
        const absenceConditions = flexAbsenceConditions(
          report.flex.contractSeconds,
          profile,
          eachDate(range.start.value, range.end.value).map((date) => {
            const day = workCalendar.dayOn(P.CalendarDate.of(date));
            if (!day) throw new P.ConflictError("calendar_not_configured");
            return {
              date,
              standardDaySeconds: A.flexSegmentOn(profile, date)?.standardDaySeconds ?? standard,
              scheduledHoliday: day.scheduledHoliday,
              legalHoliday: day.legalHoliday,
              employed: date >= window.activeStart.value && date <= window.activeEnd.value,
            };
          }),
          absences,
        );
        const intervals = report.days.flatMap((day) => day.workIntervals);
        for (const date of eachDate(range.start.value, range.end.value)) {
          const civilDate = P.CalendarDate.of(date),
            day = workCalendar.dayOn(civilDate),
            actual = report.days.find((d) => d.date === date);
          if (!day || !actual) throw new P.ConflictError("calendar_not_configured");
          const segment = A.flexSegmentOn(profile, date),
            dailyStandard = segment?.standardDaySeconds ?? standard;
          const paidLeaveSeconds = usages
            .filter((u) => u.date.value === date && date >= window.activeStart.value && date <= window.activeEnd.value)
            .reduce(
              (sum, u) =>
                sum +
                (u.unit.value === "hours"
                  ? u.hours!.value * 3600
                  : dailyStandard * (u.unit.value === "half" ? 0.5 : 1)),
              0,
            );
          const recordedSeconds = overlapWithAll(intervals, {
            start: startOfLocalDay(date, offset),
            end: startOfLocalDay(date, offset) + 86400,
          });
          days.push({
            date,
            standardDaySeconds: dailyStandard,
            absenceSeconds: absenceConditions.absenceSeconds.get(date) ?? 0,
            contractCreditSeconds: absenceConditions.credits.find((c) => c.date === date)?.seconds ?? 0,
            suspended:
              date < window.activeStart.value ||
              date > window.activeEnd.value ||
              (segment?.suspended ?? false) ||
              (protection?.conditions.restrictions.some(
                (r) => r.kind === "no_work" && r.start <= date && r.end >= date,
              ) ??
                false),
            actualSeconds: day.legalHoliday ? 0 : recordedSeconds,
            recordedSeconds,
            missingRecord: report.warnings.some(
              (warning) => recordedSeconds === 0 && warning.date === date && warning.code === "missing_work_record",
            ),
            paidLeaveSeconds,
            legalHoliday: day.legalHoliday,
            scheduledHoliday: day.scheduledHoliday,
            absent: absences.some((a) => a.unit === "day" && a.covers(civilDate)),
          });
        }
      }
      const cyclePeriod = { start: monthlyFrames[0]!.start, end: monthlyFrames.at(-1)!.end };
      try {
        const result = forecastFlexMonth({
          period: cyclePeriod,
          today: today.value,
          legalFrameSeconds,
          contractSeconds,
          standardDaySeconds: standard,
          days,
          ...(monthlyFrames.length > 1 ? { monthlyFrames } : {}),
          ...(input.plans === undefined ? {} : { plans: input.plans }),
        });
        if ((await deps.uow.begin().revision.read(t)) !== revision)
          throw new P.ConflictError("calculation_inputs_changed");
        return {
          employeeId: id.value,
          workplaceId: workplace.id.value,
          month: month.value,
          asOf: now,
          today: today.value,
          period: cyclePeriod,
          status: provisional ? ("provisional" as const) : ("ready" as const),
          ...result,
          days: result.days.map((day, index) =>
            Object.assign({}, day, {
              recordedSeconds: days[index]!.recordedSeconds,
              missingRecord: days[index]!.missingRecord,
            }),
          ),
        };
      } catch (error) {
        if (error instanceof RangeError) throw new P.ValidationError("invalid_flex_forecast_plan");
        throw error;
      }
    },
  };
  return {
    evaluate: (actor: Actor, input: ReportInput & { plans?: readonly FlexForecastPlan[] }) =>
      service.evaluate(actor, input),
    summary: createFlexForecastSummary(deps, (actor, input, context) => service.evaluate(actor, input, context)),
  };
}
