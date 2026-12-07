import * as A from "@kumibase/attendance-domain";
import { forecastFlexMonth, type FlexForecastPlan } from "@kumibase/attendance-engine";
import { eachDate, overlapWithAll, startOfLocalDay } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { createFlexForecastSummary, type FlexForecastContext } from "./flex-forecast-summary.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";

export function createFlexForecastService(
  deps: AttendanceDeps,
  reports: (actor: Actor, input: ReportInput, cutoff?: number) => Promise<MonthlyAttendance>,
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
      if (today.isBefore(period.start)) throw new P.ConflictError("flex_forecast_period_not_started");
      const assignment = context?.assignment ?? (await tx.attendanceAssignments.findByEmployee(t, id));
      const assigned = assignment?.termsOn(period.start);
      const system = context?.system ?? (assigned ? await tx.workSystems.findById(t, assigned.workSystemId) : null);
      const definition = system?.definitionOn(period.start);
      if (!definition || definition.kind.value !== "flex") throw new P.ValidationError("flex_forecast_not_flex");
      A.requireOperationalWorkplace(workplace);
      A.requireOperationalRule(terms);
      A.requireOperationalSystem(definition);
      A.requireFlexForecastPeriod(definition, {
        start: period.start.value,
        end: period.end.value,
        hireDate: employee.hireDate.value,
        retireDate: employee.retireDate?.value ?? null,
      });
      const flex = definition.flex!;
      const report = await reports(actor, input, now);
      if (!report.flex) throw new P.ValidationError("flex_forecast_not_flex");
      const uncertain = report.warnings.filter(
        (warning) => warning.code !== "insufficient_break" && warning.code !== "missing_work_record",
      );
      if (uncertain.length) throw new P.ConflictError("flex_forecast_incomplete_records");
      const workCalendar = new A.WorkCalendar(
        rule,
        calendar,
        await tx.calendarOverrides.listByWorkplace(t, workplace.id, period.start, period.end),
        deps.holidays,
      );
      const usages = (await tx.leaveUsages.listByEmployee(t, id)).filter((u) => u.isActive);
      const absences = (await tx.absences.listByEmployee(t, id)).filter((a) => a.isActive);
      if (absences.some((a) => a.unit === "hours" && !a.start.isAfter(period.end) && !a.end.isBefore(period.start)))
        throw new P.ConflictError("flex_forecast_incomplete_records");
      const profile = (await tx.flexPeriodConditions.find(t, id, workplace.id, month.value))?.conditions ?? null;
      if (profile && (profile.start !== period.start.value || profile.end !== period.end.value))
        throw new P.ConflictError("flex_conditions_period_changed");
      if (!profile && absences.some((a) => a.start.value <= period.end.value && a.end.value >= period.start.value))
        throw new P.ConflictError("flex_conditions_review_required");
      const standard = flex.standardDaySeconds!.seconds;
      const intervals = report.days.flatMap((day) => day.workIntervals);
      const offset = deps.time.offsetAt(now, workplace.timeZone.value);
      const days = eachDate(period.start.value, period.end.value).map((date) => {
        const civilDate = P.CalendarDate.of(date),
          day = workCalendar.dayOn(civilDate);
        const actual = report.days.find((d) => d.date === date);
        if (!day || !actual) throw new P.ConflictError("calendar_not_configured");
        const segment = A.flexSegmentOn(profile, date);
        const dailyStandard = segment?.standardDaySeconds ?? standard;
        const paidLeaveSeconds = usages
          .filter((u) => u.date.value === date)
          .reduce((sum, u) => {
            if (u.unit.value === "hours") throw new P.ConflictError("hourly_leave_average_requires_review");
            return sum + dailyStandard * (u.unit.value === "half" ? 0.5 : 1);
          }, 0);
        const recordedSeconds = overlapWithAll(intervals, {
          start: startOfLocalDay(date, offset),
          end: startOfLocalDay(date, offset) + 86400,
        });
        return {
          date,
          standardDaySeconds: dailyStandard,
          suspended: segment?.suspended ?? false,
          actualSeconds: day.legalHoliday ? 0 : recordedSeconds,
          recordedSeconds,
          missingRecord: report.warnings.some(
            (warning) => recordedSeconds === 0 && warning.date === date && warning.code === "missing_work_record",
          ),
          paidLeaveSeconds,
          legalHoliday: day.legalHoliday,
          scheduledHoliday: day.scheduledHoliday,
          absent: absences.some((a) => a.covers(civilDate)),
        };
      });
      try {
        const result = forecastFlexMonth({
          period: { start: period.start.value, end: period.end.value },
          today: today.value,
          legalFrameSeconds: report.flex.legalFrameSeconds,
          contractSeconds: profile?.contractSeconds ?? flex.contractSeconds!.seconds,
          standardDaySeconds: standard,
          days,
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
          period: report.period,
          status: report.warnings.some((w) => w.code === "missing_work_record")
            ? ("provisional" as const)
            : ("ready" as const),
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
