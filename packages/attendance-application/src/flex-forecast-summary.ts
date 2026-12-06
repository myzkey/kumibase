import * as A from "@kumibase/attendance-domain";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import type { ReportInput } from "./operations.ts";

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
      const candidates = [];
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
        const reference = employee.hireDate.isAfter(period.start) ? employee.hireDate : period.start;
        if (employment.termsOn(reference)?.workplaceId.equals(workplace.id))
          candidates.push({ workplace, rule, terms, period, reference });
      }
      if (!activeInPeriod && knownPeriod) {
        row.status = "not_active";
        row.reasonCode = "employee_not_active_in_period";
        return;
      }
      if (candidates.length !== 1) {
        if (candidates.length > 1) {
          row.status = "review_required";
          row.reasonCode = "workplace_change_requires_split";
        }
        return;
      }
      const { workplace, rule, terms, period, reference } = candidates[0]!;
      row.workplaceId = workplace.id.value;
      row.workplaceName = workplace.name.value;
      row.period = { start: period.start.value, end: period.end.value };
      if (!terms || !rule) {
        row.reasonCode = "calendar_not_configured";
        return;
      }
      const assignment = await tx.attendanceAssignments.findByEmployee(tenant, id);
      const assigned = assignment?.termsOn(reference);
      const system = assigned ? await tx.workSystems.findById(tenant, assigned.workSystemId) : null;
      const definition = system?.definitionOn(reference);
      if (!definition || !assignment || !system) return;
      row.workSystem = definition.kind.value;
      if (definition.kind.value !== "flex") {
        row.status = "unsupported";
        row.reasonCode = "flex_forecast_not_flex";
        return;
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
        row.status = forecast.status;
        row.reasonCode = null;
        row.period = forecast.period;
        row.asOf = forecast.asOf;
        row.actualSeconds = forecast.actualSeconds;
        row.projectedOvertimeSeconds = forecast.projectedOvertimeSeconds;
        row.projectedShortageSeconds = forecast.projectedShortageSeconds;
      } catch (error) {
        if (
          !(error instanceof P.ValidationError || error instanceof P.ConflictError || error instanceof P.NotFoundError)
        )
          throw error;
        if (error.code === "calculation_inputs_changed") throw error;
        row.status =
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
        row.reasonCode = error.code;
      }
    };
    await calculate();
    if ((await deps.uow.begin().revision.read(tenant)) !== revision)
      throw new P.ConflictError("calculation_inputs_changed");
    return row;
  };
}
