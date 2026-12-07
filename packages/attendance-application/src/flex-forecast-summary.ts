import * as A from "@kumibase/attendance-domain";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import type { ReportInput } from "./operations.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";

export type FlexForecastContext = {
  employee: P.Employee;
  workplace: P.Workplace;
  rule: A.WorkRule;
  assignment: A.AttendanceAssignment;
  system: A.WorkSystem;
};

type Forecast = {
  period: { start: string; end: string };
  asOf: number;
  status: "ready" | "provisional";
  actualSeconds: number;
  projectedOvertimeSeconds: number;
  projectedShortageSeconds: number;
};
type Summary = {
  workplaces?: { workplaceId: string; workplaceName: string }[];
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  workplaceId: string | null;
  workplaceName: string | null;
  month: string;
  period: { start: string; end: string } | null;
  workSystem: "fixed" | "flex" | "monthly_variable" | null;
  status: "ready" | "provisional" | "unsupported" | "unconfigured" | "review_required" | "not_active" | "not_started";
  reasonCode: string | null;
  asOf: number;
  actualSeconds: number | null;
  projectedOvertimeSeconds: number | null;
  projectedShortageSeconds: number | null;
};

/** One bounded employee calculation per request. The overview controls concurrency. */
export function createFlexForecastSummary(
  deps: AttendanceDeps,
  evaluate: (actor: Actor, input: ReportInput, context?: FlexForecastContext) => Promise<Forecast>,
) {
  return async (actor: Actor, input: { employeeId: string; month: string }): Promise<Summary> => {
    // No employee target: self-only attendance viewers must never enumerate coworkers.
    if (actor.membership.authorize("attendance.view") !== "tenant") throw new P.ForbiddenError("forbidden");
    const id = P.EmployeeId.of(input.employeeId),
      month = A.PayrollMonth.of(input.month);
    const tx = deps.uow.begin(),
      tenant = actor.membership.tenantId;
    const revision = await tx.revision.read(tenant);
    const employee = await tx.employees.findById(tenant, id);
    if (!employee) throw new P.NotFoundError("employee_not_found");
    const row: Summary = {
      employeeId: id.value,
      employeeCode: employee.code.value,
      employeeName: employee.name.value,
      workplaceId: null,
      workplaceName: null,
      month: month.value,
      period: null,
      workSystem: null,
      status: "unconfigured",
      reasonCode: "attendance_not_configured",
      asOf: deps.clock.now(),
      actualSeconds: null,
      projectedOvertimeSeconds: null,
      projectedShortageSeconds: null,
    };
    const calculate = async () => {
      const employment = await tx.employmentHistories.findByEmployee(tenant, id);
      if (!employment) return;
      const anchor = P.CalendarDate.of(`${month.value}-01`);
      const candidates: {
        workplace: P.Workplace;
        rule: A.WorkRule | null;
        terms: A.WorkRuleTerms | null | undefined;
        period: ReturnType<A.PayrollMonth["period"]>;
        reference: P.CalendarDate;
      }[] = [];
      let activeInPeriod = false;
      let knownPeriod = false;
      for (const wid of new Set(employment.history.entries.map((entry) => entry.value.workplaceId.value))) {
        const workplace = await tx.workplaces.findById(tenant, P.WorkplaceId.of(wid));
        if (!workplace) continue;
        const rule = await tx.workRules.findByWorkplace(tenant, workplace.id);
        const terms = rule?.termsOn(anchor);
        if (terms) knownPeriod = true;
        const period = month.period(terms?.closingDay ?? A.ClosingDay.endOfMonth());
        if (
          employee.hireDate.isAfter(period.end) ||
          (employee.retireDate && employee.retireDate.isBefore(period.start))
        )
          continue;
        activeInPeriod = true;
        const owned = workplaceEmploymentPeriods(employee, employment, workplace.id).find(
          (span) => span.start <= period.end.value && span.end >= period.start.value,
        );
        if (owned) {
          const reference = P.CalendarDate.of(owned.start > period.start.value ? owned.start : period.start.value);
          candidates.push({ workplace, rule, terms, period, reference });
        }
      }
      if (!activeInPeriod && knownPeriod) {
        row.status = "not_active";
        row.reasonCode = "employee_not_active_in_period";
        return;
      }
      const evaluateCandidate = async (candidate: (typeof candidates)[number]): Promise<Summary> => {
        const target: Summary = { ...row };
        const { workplace, rule, terms, period, reference } = candidate;
        target.workplaceId = workplace.id.value;
        target.workplaceName = workplace.name.value;
        target.period = { start: period.start.value, end: period.end.value };
        if (!terms || !rule) {
          target.reasonCode = "calendar_not_configured";
          return target;
        }
        const assignment = await tx.attendanceAssignments.findByEmployee(tenant, id);
        const assigned = assignment?.termsOn(reference);
        const system = assigned ? await tx.workSystems.findById(tenant, assigned.workSystemId) : null;
        const definition = system?.definitionOn(reference);
        if (!definition || !assignment || !system) return target;
        target.workSystem = definition.kind.value;
        if (definition.kind.value !== "flex") {
          target.status = "unsupported";
          target.reasonCode = "flex_forecast_not_flex";
          return target;
        }
        try {
          const forecast = await evaluate(
            actor,
            {
              employeeId: id.value,
              workplaceId: workplace.id.value,
              month: month.value,
            },
            { employee, workplace, rule, assignment, system },
          );
          target.status = forecast.status;
          target.reasonCode = null;
          target.period = forecast.period;
          target.asOf = forecast.asOf;
          target.actualSeconds = forecast.actualSeconds;
          target.projectedOvertimeSeconds = forecast.projectedOvertimeSeconds;
          target.projectedShortageSeconds = forecast.projectedShortageSeconds;
        } catch (error) {
          if (
            !(
              error instanceof P.ValidationError ||
              error instanceof P.ConflictError ||
              error instanceof P.NotFoundError
            )
          )
            throw error;
          if (error.code === "calculation_inputs_changed") throw error;
          target.status =
            error.code === "flex_forecast_period_not_started"
              ? "not_started"
              : [
                    "calendar_not_configured",
                    "attendance_not_configured",
                    "attendance_not_effective",
                    "work_rule_not_effective",
                    "work_system_not_effective",
                  ].includes(error.code)
                ? "unconfigured"
                : "review_required";
          target.reasonCode = error.code;
        }
        return target;
      };
      const results: Summary[] = [];
      for (const candidate of candidates) results.push(await evaluateCandidate(candidate));
      if (results.length === 0) return;
      const unavailable = results.find((result) => result.status !== "ready" && result.status !== "provisional");
      Object.assign(row, unavailable ?? results[0]);
      if (results.length > 1) {
        row.workplaces = results
          .filter((result) => result.workplaceId !== null)
          .map((result) => ({ workplaceId: result.workplaceId!, workplaceName: result.workplaceName! }));
        row.workplaceName = row.workplaces.map((result) => result.workplaceName).join(" / ");
        if (!unavailable) {
          row.status = results.some((result) => result.status === "provisional") ? "provisional" : "ready";
          row.actualSeconds = results.reduce((sum, result) => sum + result.actualSeconds!, 0);
          row.projectedOvertimeSeconds = results.reduce((sum, result) => sum + result.projectedOvertimeSeconds!, 0);
          row.projectedShortageSeconds = results.reduce((sum, result) => sum + result.projectedShortageSeconds!, 0);
          row.period = {
            start: results.map((result) => result.period!.start).toSorted()[0]!,
            end: results
              .map((result) => result.period!.end)
              .toSorted()
              .at(-1)!,
          };
        }
      }
    };
    await calculate();
    if ((await deps.uow.begin().revision.read(tenant)) !== revision)
      throw new P.ConflictError("calculation_inputs_changed");
    return row;
  };
}
