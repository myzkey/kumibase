import * as A from "@kumibase/attendance-domain";
import {
  calculate,
  buildWorkSpans,
  type CalculationResult,
  type DayContext,
  type WorkSystem as EngineSystem,
  type WorkingTimeRuleProvider,
} from "@kumibase/attendance-engine";
import { eachDate, startOfLocalDay } from "@kumibase/datetime";
import { type Actor, type Clock, type IdGenerator, recordChanges } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import { createAgreementConditionsService } from "./agreement-conditions.ts";
import { clipFlexPunches } from "./clip-flex-punches.ts";
import { guardOpenPeriod } from "./closing-guard.ts";
import { createComplianceService } from "./compliance-service.ts";
import { createEmployeeRetirementService } from "./employee-retirement.ts";
import { flexAbsenceConditions } from "./flex-absence-conditions.ts";
import { createFlexForecastService } from "./flex-forecast-service.ts";
import { createFlexPeriodConditionsService } from "./flex-period-conditions.ts";
import { requireHourlyLeaveConversion } from "./hourly-leave-conversion.ts";
import { createLaborRecords } from "./labor-records.ts";
import { createAttendanceOperations, type OperationRules } from "./operations.ts";
import { createPayrollHandoff } from "./payroll-handoff.ts";
import { periodBoundaryWarnings } from "./period-boundary.ts";
import type { AttendanceUnitOfWork, AttendanceUnitOfWorkFactory, CivilTime } from "./ports.ts";
import { protectedMonthFacts } from "./protected-month-facts.ts";
import { createAttendanceSettings } from "./settings.ts";
import { createSupportedScope } from "./supported-scope.ts";
import { createWorkProtectionService } from "./work-protection.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";

export type AttendanceDeps = {
  uow: AttendanceUnitOfWorkFactory;
  clock: Clock;
  ids: IdGenerator;
  time: CivilTime;
  holidays: A.NationalHolidays;
  operationRules?: OperationRules;
  capabilities?: A.AttendanceCapabilities;
  supportedScope?: ReturnType<typeof createSupportedScope>;
  retentionPolicy?: P.RecordRetentionPolicy;
  rules: (profile: { sme: boolean; specialMeasureWorkplace: boolean }) => WorkingTimeRuleProvider;
};
export type PunchDto = {
  id: string;
  employeeId: string;
  kind: A.PunchKind["value"];
  occurredAt: number;
  recordedAt: number;
  source: A.PunchSource["value"];
};
export type PunchInput = {
  kind: string;
  occurredAt: number | null;
  source: string;
  location: { lat: number; lng: number } | null;
};
export const punchDto = (p: A.PunchEvent): PunchDto => ({
  id: p.id.value,
  employeeId: p.employeeId.value,
  kind: p.kind.value,
  occurredAt: p.occurredAt.value,
  recordedAt: p.recordedAt.value,
  source: p.source.value,
});
function storedPunch(response: string): PunchDto {
  const value: unknown = JSON.parse(response);
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !("employeeId" in value) ||
    typeof value.employeeId !== "string" ||
    !("kind" in value) ||
    typeof value.kind !== "string" ||
    !("occurredAt" in value) ||
    typeof value.occurredAt !== "number" ||
    !("recordedAt" in value) ||
    typeof value.recordedAt !== "number" ||
    !("source" in value) ||
    typeof value.source !== "string"
  )
    throw new Error("invalid idempotency response");
  return {
    id: A.PunchEventId.of(value.id).value,
    employeeId: P.EmployeeId.of(value.employeeId).value,
    kind: A.PunchKind.of(value.kind).value,
    occurredAt: P.Timestamp.of(value.occurredAt).value,
    recordedAt: P.Timestamp.of(value.recordedAt).value,
    source: A.PunchSource.of(value.source).value,
  };
}
type EmployeeState = {
  employee: P.Employee;
  employment: P.EmploymentHistory;
  assignment: A.AttendanceAssignment;
  tenant: P.Tenant;
};
async function employeeState(tx: AttendanceUnitOfWork, actor: Actor, id: P.EmployeeId): Promise<EmployeeState> {
  const t = actor.membership.tenantId,
    e = await tx.employees.findById(t, id);
  if (!e) throw new P.NotFoundError("employee_not_found");
  const h = await tx.employmentHistories.findByEmployee(t, id),
    a = await tx.attendanceAssignments.findByEmployee(t, id),
    tenant = await tx.tenants.findById(t);
  if (!h || !a || !tenant) throw new P.ConflictError("attendance_not_configured");
  return { employee: e, employment: h, assignment: a, tenant };
}
const active = (e: P.Employee, date: P.CalendarDate) =>
  !date.isBefore(e.hireDate) && !(e.retireDate && date.isAfter(e.retireDate));
const previousMonth = (m: A.PayrollMonth, n: number) => {
  const index = m.year * 12 + m.month - 1 - n;
  return A.PayrollMonth.from(Math.floor(index / 12), (index % 12) + 1);
};

export function createAttendance(deps: AttendanceDeps) {
  const settings = createAttendanceSettings(deps);
  const point = async (tx: AttendanceUnitOfWork, actor: Actor, state: EmployeeState, at: number) => {
    const ids = [...new Set(state.employment.history.entries.map((e) => e.value.workplaceId.value))];
    const candidates = [];
    for (const id of ids) {
      const w = await tx.workplaces.findById(actor.membership.tenantId, P.WorkplaceId.of(id));
      if (!w) throw new P.ConflictError("workplace_not_configured");
      const date = P.CalendarDate.of(deps.time.dateAt(at, w.timeZone.value));
      if (state.employment.termsOn(date)?.workplaceId.equals(w.id)) candidates.push({ w, date });
    }
    if (candidates.length !== 1) throw new P.ConflictError("workplace_at_punch_ambiguous");
    const chosen = candidates[0]!;
    if (!active(state.employee, chosen.date)) throw new P.ConflictError("outside_employment");
    const assignment = state.assignment.termsOn(chosen.date);
    if (!assignment) throw new P.ConflictError("attendance_not_configured");
    const definition = (
        await tx.workSystems.findById(actor.membership.tenantId, assignment.workSystemId)
      )?.definitionOn(chosen.date),
      rule = (await tx.workRules.findByWorkplace(actor.membership.tenantId, chosen.w.id))?.termsOn(chosen.date);
    if (!definition || !rule) throw new P.ConflictError("attendance_not_configured");
    A.requireOperationalWorkplace(chosen.w);
    A.requireOperationalSystem(definition, deps.capabilities);
    A.requireOperationalRule(rule);
    if (definition.kind.value === "flex") {
      const punchMonth = A.PayrollMonth.containing(chosen.date, rule.closingDay);
      const range = punchMonth.period(rule.closingDay);
      const punchConditions = await tx.flexPeriodConditions.find(
        actor.membership.tenantId,
        state.employee.id,
        chosen.w.id,
        punchMonth.value,
      );
      A.requireFlexForecastPeriod(definition, {
        start: range.start.value,
        contractReviewed: punchConditions?.conditions != null,
        end: range.end.value,
        hireDate: state.employee.hireDate.value,
        retireDate: state.employee.retireDate?.value ?? null,
      });
    }
    if (assignment.leaveGrantMethod.kind !== "hire_date")
      throw new P.ConflictError("advanced_leave_grant_support_pending");
    return chosen;
  };
  const guard = (tx: AttendanceUnitOfWork, actor: Actor, w: P.Workplace, date: P.CalendarDate) =>
    guardOpenPeriod(tx, actor.membership.tenantId, w.id, date, deps.ids);
  const report = async (
    actor: Actor,
    input: { employeeId: string; workplaceId: string; month: string },
    cutoff?: number,
    capture?: Map<string, CalculationResult>,
  ) => {
    const id = P.EmployeeId.of(input.employeeId);
    actor.membership.authorize("attendance.view", { employeeId: id });
    const tx = deps.uow.begin(),
      t = actor.membership.tenantId,
      revision = await tx.revision.read(t),
      state = await employeeState(tx, actor, id),
      w = await tx.workplaces.findById(t, P.WorkplaceId.of(input.workplaceId));
    if (!w) throw new P.NotFoundError("workplace_not_found");
    const requestedMonth = A.PayrollMonth.of(input.month);
    const frozen = await tx.closingPeriods.find(t, w.id, requestedMonth);
    if (frozen?.isClosed) {
      const snapshots = await tx.closingPeriods.listSnapshots(t, frozen.id, frozen.closedSeq!);
      const snapshot = snapshots.find((v) => v.employeeId.equals(id));
      if (!snapshot?.report || !snapshot.manifest) throw new P.ConflictError("closing_manifest_required");
      await snapshot.manifest.verifyInput();
      capture?.set(requestedMonth.value, snapshot.report);
      if ((await tx.revision.read(t)) !== revision) throw new P.ConflictError("calculation_inputs_changed");
      return { ...snapshot.report, employeeId: id.value, workplaceId: w.id.value, month: input.month, isClosed: true };
    }
    const rule = await tx.workRules.findByWorkplace(t, w.id),
      calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
    if (!rule || !calendar) throw new P.ConflictError("calendar_not_configured");
    const systemCache = new Map<string, A.WorkSystem>();
    const resultCache = new Map<string, CalculationResult>();
    const protectionFacts = new Map<string, A.ProtectedMonthFacts>();
    const frozenMonths = new Set<string>();
    const protection = await tx.workProtections.latest(t, id);
    const requestedTerms = rule.termsOn(P.CalendarDate.of(`${requestedMonth.value}-01`));
    if (!requestedTerms) throw new P.ConflictError("work_rule_not_effective");
    const requestedRange = requestedMonth.period(requestedTerms.closingDay);
    const earliestRequest = protection?.conditions.restrictions
      .filter(
        (r) =>
          r.kind === "overtime_24_150" &&
          r.start <= requestedRange.end.value &&
          r.end >= previousMonth(requestedMonth, 2).period(requestedTerms.closingDay).start.value,
      )
      .map((r) => r.annualStart!)
      .toSorted()[0];
    const historyStart = previousMonth(requestedMonth, 2).period(requestedTerms.closingDay).start;
    const readFrom = P.CalendarDate.of(
        earliestRequest && earliestRequest < historyStart.value ? earliestRequest : historyStart.value,
      ).plusDays(-7),
      readTo = A.shiftPayrollMonth(requestedMonth, 2).period(requestedTerms.closingDay).end.plusDays(1);
    const allOverrides = await tx.calendarOverrides.listByWorkplace(t, w.id, readFrom, readTo);
    const allShifts = await tx.shifts.listCurrent(t, id, readFrom, readTo);
    const allPunches = await tx.punches.listByEmployee(
      t,
      id,
      P.Timestamp.of(Math.max(0, startOfLocalDay(readFrom.value, 32400))),
      P.Timestamp.of(startOfLocalDay(readTo.plusDays(1).value, 32400) - 1),
    );
    const usages = await tx.leaveUsages.listByEmployee(t, id),
      requests = await tx.requests.listByEmployee(t, id),
      absences = await tx.absences.listByEmployee(t, id);
    const profiles = await tx.flexPeriodConditions.listLatest(t, id);

    const compute = async (month: A.PayrollMonth): Promise<CalculationResult> => {
      const cached = resultCache.get(month.value);
      if (cached) return cached;
      if (!month.equals(requestedMonth)) {
        const priorClosing = await tx.closingPeriods.find(t, w.id, month);
        if (priorClosing?.isClosed) {
          const snapshot = (await tx.closingPeriods.listSnapshots(t, priorClosing.id, priorClosing.closedSeq!)).find(
            (row) => row.employeeId.equals(id),
          );
          if (!snapshot?.report || !snapshot.manifest) throw new P.ConflictError("closing_manifest_required");
          await snapshot.manifest.verifyInput();
          protectionFacts.set(
            month.value,
            protectedMonthFacts(
              snapshot.report,
              (date) =>
                new A.WorkCalendar(rule, calendar, allOverrides, deps.holidays).dayOn(P.CalendarDate.of(date)) ?? {
                  legalHoliday: false,
                  scheduledHoliday: true,
                },
              32400,
            ),
          );
          frozenMonths.add(month.value);
          resultCache.set(month.value, snapshot.report);
          return snapshot.report;
        }
      }
      const anchor = P.CalendarDate.of(`${month.value}-01`),
        terms = rule.termsOn(anchor);
      if (!terms) throw new P.ConflictError("work_rule_not_effective");
      const period = month.period(terms.closingDay),
        from = period.start.plusDays(-7),
        to = period.end.plusDays(1);
      const ownedPeriods = workplaceEmploymentPeriods(state.employee, state.employment, w.id).filter(
        (span) => span.start <= period.end.value && span.end >= period.start.value,
      );
      if (ownedPeriods.length === 0) throw new P.NotFoundError("employee_not_active_in_period");
      if (ownedPeriods.length > 1) throw new P.ConflictError("workplace_multiple_segments_require_review");
      const owned = ownedPeriods[0]!;
      const reference = P.CalendarDate.of(owned.start > period.start.value ? owned.start : period.start.value);
      if (reference.isAfter(period.end) || !active(state.employee, reference))
        throw new P.NotFoundError("employee_not_active_in_period");
      const assignment = state.assignment.termsOn(reference);
      if (!assignment) throw new P.ConflictError("attendance_not_effective");
      const loadSystem = async (key: A.WorkSystemId) => {
        let s = systemCache.get(key.value);
        if (!s) {
          s = (await tx.workSystems.findById(t, key)) ?? undefined;
          if (!s) throw new P.ConflictError("work_system_not_configured");
          systemCache.set(key.value, s);
        }
        return s;
      };
      const system = await loadSystem(assignment.workSystemId),
        def = system.definitionOn(reference);
      if (!def) throw new P.ConflictError("work_system_not_effective");
      const profile =
        def.kind.value === "flex"
          ? (profiles.find((p) => p.workplaceId.equals(w.id) && p.month === month.value)?.conditions ?? null)
          : null;
      if (profile && (profile.start !== period.start.value || profile.end !== period.end.value))
        throw new P.ConflictError("flex_conditions_period_changed");
      if (
        def.kind.value === "flex" &&
        (deps.capabilities ?? A.INITIAL_ATTENDANCE_CAPABILITIES).flexPolicy !== undefined
      ) {
        A.requireOperationalWorkplace(w);
        A.requireOperationalRule(terms);
        A.requireOperationalSystem(def, deps.capabilities);
        A.requireFlexForecastPeriod(def, {
          start: period.start.value,
          end: period.end.value,
          hireDate: state.employee.hireDate.value,
          contractReviewed: profile !== null,
          retireDate: state.employee.retireDate?.value ?? null,
        });
      }

      // 現エンジンの1期間1オフセット・1週起算日の前提を検証する。変更を黙って丸めない。
      const offset = deps.time.offsetAt(startOfLocalDay(reference.value, 0) + 43200, w.timeZone.value);
      const overrides = allOverrides,
        workCalendar = new A.WorkCalendar(rule, calendar, overrides, deps.holidays),
        shifts = allShifts,
        shiftMap = new Map(shifts.map((s) => [s.date.value, s.schedule])),
        contexts = new Map<string, DayContext>();
      for (const raw of eachDate(from.value, to.value)) {
        const date = P.CalendarDate.of(raw),
          r = rule.termsOn(date),
          em = state.employment.termsOn(date),
          at = state.assignment.termsOn(date);
        if (!active(state.employee, date)) {
          contexts.set(raw, { legalHoliday: workCalendar.dayOn(date)?.legalHoliday ?? false, scheduledHoliday: true });
          continue;
        }
        if (!em || !at || !r) throw new P.ConflictError("attendance_not_effective");
        if (!em.workplaceId.equals(w.id)) {
          if (def.kind.value !== "flex") throw new P.ConflictError("workplace_change_requires_split");
          contexts.set(raw, { legalHoliday: workCalendar.dayOn(date)?.legalHoliday ?? false, scheduledHoliday: true });
          continue;
        }
        if (!r.closingDay.equals(terms.closingDay) || !r.weekStart.equals(terms.weekStart))
          throw new P.ConflictError("work_rule_change_requires_split");
        for (const hour of [0, 12])
          if (deps.time.offsetAt(startOfLocalDay(raw, 0) + hour * 3600, w.timeZone.value) !== offset)
            throw new P.ValidationError("timezone_transition_not_supported");
        const d = (await loadSystem(at.workSystemId)).definitionOn(date),
          cal = workCalendar.dayOn(date);
        if (!d || !cal) throw new P.ConflictError("attendance_not_effective");
        if (
          date.value >= period.start.value &&
          date.value <= period.end.value &&
          (d.kind.value !== def.kind.value ||
            (d.kind.value === "flex" && JSON.stringify(d.flex) !== JSON.stringify(def.flex) && !profile))
        )
          throw new P.ConflictError("work_system_change_requires_split");
        if (profile && d.kind.value === "flex") A.requireOperationalSystem(d, deps.capabilities);
        const schedule =
          d.kind.value === "monthly_variable"
            ? (shiftMap.get(raw) ?? null)
            : !cal.scheduledHoliday
              ? d.scheduleOn(date.weekday)
              : null;
        const scheduledHoliday =
          d.kind.value === "monthly_variable" && shiftMap.has(raw)
            ? cal.legalHoliday || schedule === null
            : cal.scheduledHoliday ||
              (d.kind.value === "fixed" && d.fixedWeekdays !== null && d.scheduleOn(date.weekday) === null);
        contexts.set(raw, { ...cal, scheduledHoliday, ...(schedule ? { schedule: schedule.engine } : {}) });
      }
      const dayContext = (date: string): DayContext =>
        contexts.get(date) ?? { legalHoliday: false, scheduledHoliday: true };
      const punches = allPunches.filter(
        (p) =>
          p.occurredAt.value >= startOfLocalDay(from.value, offset) &&
          p.occurredAt.value < startOfLocalDay(to.plusDays(1).value, offset),
      );
      const paidLeave = usages
        .filter(
          (u) =>
            u.isActive &&
            u.date.value >= period.start.value &&
            u.date.value <= period.end.value &&
            u.date.value >= owned.start &&
            u.date.value <= owned.end,
        )
        .map((u) => {
          const leaveTerms = state.assignment.termsOn(u.date);
          if (u.unit.value === "hours") {
            if (!leaveTerms?.hourlyLeaveAgreement) throw new P.ConflictError("hourly_leave_agreement_history_missing");
            if (leaveTerms.hourlyLeaveAgreement.unitHours === null)
              throw new P.ConflictError("hourly_leave_unit_requires_review");
            if (u.hours!.value % leaveTerms.hourlyLeaveAgreement.unitHours !== 0)
              throw new P.ValidationError("hourly_leave_unit_mismatch");
            const definition = systemCache.get(leaveTerms.workSystemId.value)?.definitionOn(u.date);
            if (!definition) throw new P.ConflictError("leave_schedule_history_incomplete");
            requireHourlyLeaveConversion(
              definition,
              leaveTerms.hourlyLeaveAgreement,
              A.flexSegmentOn(profile, u.date.value)?.standardDaySeconds,
            );
          }
          const schedule = dayContext(u.date.value).schedule;
          const standard = schedule
            ? schedule.end - schedule.start - schedule.breakSeconds
            : (A.flexSegmentOn(profile, u.date.value)?.standardDaySeconds ?? def.flex?.standardDaySeconds?.seconds);
          if (u.unit.value !== "hours" && standard === undefined)
            throw new P.ConflictError("leave_day_schedule_required");
          return {
            date: u.date.value,
            seconds: u.unit.value === "hours" ? u.hours!.value * 3600 : standard! * (u.unit.value === "half" ? 0.5 : 1),
          };
        });
      const assignmentStart = state.assignment.history.entries.findLast(
        (e) => !e.effectiveFrom.isAfter(reference),
      )!.effectiveFrom;
      const systemStart = system.history.entries.findLast((e) => !e.effectiveFrom.isAfter(reference))!.effectiveFrom;
      const fallbackStart = A.PayrollMonth.containing(
        assignmentStart.isAfter(systemStart) ? assignmentStart : systemStart,
        terms.closingDay,
      ).period(terms.closingDay).start;
      const settlementWindow = def.flex
        ? A.flexSettlementWindow(
            def.flex,
            month,
            terms.closingDay,
            fallbackStart,
            P.CalendarDate.of(owned.start),
            owned.end === "9999-12-31" ? null : P.CalendarDate.of(owned.end),
          )
        : null;
      if (settlementWindow?.partial && def.flex?.operationReview?.partialPeriodMethod !== "calendar_days" && !profile)
        throw new P.ValidationError("flex_partial_period_requires_review");
      const defaultContribution = settlementWindow?.contractContribution ?? 0;
      const absenceConditions = def.flex
        ? flexAbsenceConditions(
            defaultContribution,
            profile,
            eachDate(period.start.value, period.end.value).map((date) => ({
              date,
              standardDaySeconds:
                A.flexSegmentOn(profile, date)?.standardDaySeconds ?? def.flex!.standardDaySeconds?.seconds ?? 0,
              scheduledHoliday: dayContext(date).scheduledHoliday,
              legalHoliday: dayContext(date).legalHoliday,
              employed: active(state.employee, P.CalendarDate.of(date)) && date >= owned.start && date <= owned.end,
            })),
            absences,
          )
        : null;
      let engineSystem: EngineSystem;
      if (def.kind.value === "flex") {
        const flex = def.flex!,
          window = settlementWindow!,
          prior = [];
        for (let before = window.activeIndex; before > 0; before--) {
          const previous = await compute(previousMonth(month, before));
          if (!previous.flex) throw new P.ConflictError("flex_prior_month_missing");
          prior.push(previous.flex.summary);
        }
        engineSystem = {
          kind: "flex",
          settlement: { months: window.activeMonths, index: window.activeIndex, prior },
          frameBasis: flex.frameBasis.value,
          contractSeconds: absenceConditions!.contractSeconds,
          ...(window.activeIndex === window.activeMonths - 1
            ? {
                settlementContractSeconds:
                  prior.reduce((sum, priorMonth) => sum + priorMonth.contractSeconds, 0) +
                  absenceConditions!.contractSeconds,
              }
            : {}),
          activeCalendarDays: window.activeDays,
          averageCalendarDays: eachDate(period.start.value, period.end.value).length,
        };
      } else engineSystem = { kind: def.kind.value };
      let enginePunches = A.PunchLog.of(id, punches).toEngine();
      if (cutoff !== undefined) {
        if (punches.some((punch) => punch.occurredAt.value > cutoff))
          throw new P.ConflictError("flex_forecast_incomplete_records");
        enginePunches = enginePunches.filter((p) => p.at <= cutoff);
        let activeAt: number | null = null,
          activeIndex = -1,
          breakIndex = -1;
        for (const [index, punch] of enginePunches.entries()) {
          if (punch.kind === "clock_in") {
            activeAt = punch.at;
            activeIndex = index;
            breakIndex = -1;
          } else if (punch.kind === "clock_out") {
            activeAt = null;
            activeIndex = -1;
            breakIndex = -1;
          } else if (punch.kind === "break_start" && breakIndex === -1) breakIndex = index;
          else if (punch.kind === "break_end") breakIndex = -1;
        }
        const sequence = buildWorkSpans(enginePunches).warnings;
        const cleanOpenSession = sequence.length === 1 && sequence[0]?.code === "missing_clock_out";
        if (
          cleanOpenSession &&
          activeAt !== null &&
          deps.time.dateAt(activeAt, w.timeZone.value) === deps.time.dateAt(cutoff, w.timeZone.value)
        ) {
          const boundary = breakIndex >= 0 ? enginePunches[breakIndex]!.at : cutoff;
          // End a preview at the current break's start. Equal-time clock-out is
          // ordered before break-end by the engine, so fabricating both at now
          // would create an invalid sequence. Persisted events are untouched.
          enginePunches =
            boundary === activeAt
              ? enginePunches.slice(0, activeIndex)
              : [
                  ...enginePunches.filter((_p, index) => index !== breakIndex),
                  { at: boundary, kind: "clock_out" as const },
                ];
        }
      }
      let ownershipWarnings: CalculationResult["warnings"] = [];
      if (
        def.kind.value === "flex" &&
        state.employment.history.entries.some((entry) => !entry.value.workplaceId.equals(w.id))
      ) {
        const clipped = clipFlexPunches(enginePunches, owned, offset);
        enginePunches = clipped.punches;
        ownershipWarnings = clipped.warnings;
      }
      let result: CalculationResult;
      try {
        result = calculate({
          period: { start: period.start.value, end: period.end.value },
          rules: deps.rules({ sme: state.tenant.size.isSme, specialMeasureWorkplace: w.specialMeasure }),
          timeZoneOffset: offset,
          weekStart: terms.weekStart.value,
          workSystem: engineSystem,
          punches: enginePunches,
          dayContext,
          options: { autoDeductBreakShortfall: terms.autoDeductBreak },
          paidLeave,
          contractCredits: absenceConditions?.credits ?? [],
          breakDeductionWaivers: requests
            .filter((r) => r.isApproved && r.payload.type.value === "break_waiver")
            .map((r) => r.payload.date.value),
        });
      } catch (error) {
        if (error instanceof RangeError) throw new P.ValidationError("unsupported_calculation_period");
        throw error;
      }
      result.warnings.push(
        ...ownershipWarnings.filter(
          (warning) => !warning.date || (warning.date >= period.start.value && warning.date <= period.end.value),
        ),
        ...periodBoundaryWarnings(enginePunches, result.period, offset),
      );
      const today = deps.time.dateAt(deps.clock.now(), w.timeZone.value);
      for (const d of result.days) {
        const context = dayContext(d.date);
        const segment = A.flexSegmentOn(profile, d.date);
        if (segment?.suspended && d.workedSeconds > 0)
          result.warnings.push({ code: "absence_work_overlap", date: d.date });
        const taken = paidLeave.filter((u) => u.date === d.date).reduce((sum, u) => sum + u.seconds, 0);
        const absence = absences.filter((a) => a.isActive && a.unit === "day" && a.covers(P.CalendarDate.of(d.date)));
        if (
          taken > 0 &&
          d.workedSeconds > 0 &&
          taken >=
            (context.schedule
              ? context.schedule.end - context.schedule.start - context.schedule.breakSeconds
              : (segment?.standardDaySeconds ?? def.flex?.standardDaySeconds?.seconds ?? 0))
        )
          result.warnings.push({ code: "leave_work_overlap", date: d.date });
        if (absence.length && absences.filter((a) => a.isActive && a.covers(P.CalendarDate.of(d.date))).length > 1)
          result.warnings.push({ code: "overlapping_absence", date: d.date });
        const partialSeconds = context.scheduledHoliday
          ? 0
          : absences
              .filter((a) => a.isActive && a.unit === "hours" && a.covers(P.CalendarDate.of(d.date)))
              .reduce((sum, a) => sum + a.secondsPerDay!, 0);
        const capacity = context.schedule
          ? context.schedule.end - context.schedule.start - context.schedule.breakSeconds
          : def.flex
            ? (segment?.standardDaySeconds ?? def.flex.standardDaySeconds?.seconds ?? null)
            : null;
        if (
          partialSeconds > 0 &&
          (capacity === null || partialSeconds + taken + (def.flex ? 0 : d.withinScheduledSeconds) > capacity)
        )
          result.warnings.push({ code: "absence_work_overlap", date: d.date });
        if (absence.length && d.workedSeconds > 0) result.warnings.push({ code: "absence_work_overlap", date: d.date });
        if ((absence.length || segment?.suspended) && taken > 0)
          result.warnings.push({ code: "absence_leave_overlap", date: d.date });
        const requiredSeconds =
          capacity ?? segment?.standardDaySeconds ?? def.flex?.standardDaySeconds?.seconds ?? null;
        const covered = requiredSeconds !== null && taken + partialSeconds >= requiredSeconds;
        if (
          d.date < today &&
          !context.scheduledHoliday &&
          d.workedSeconds === 0 &&
          !covered &&
          absence.length === 0 &&
          !segment?.suspended
        )
          result.warnings.push({ code: "missing_work_record", date: d.date });
      }
      const facts = protectedMonthFacts(result, dayContext, offset);
      if (engineSystem.kind === "flex" && settlementWindow) {
        facts.flexPeriodStart = settlementWindow.activeStart.value;
        facts.flexPeriodEnd = settlementWindow.activeEnd.value;
        if (
          protection?.conditions.restrictions.some(
            (restriction) =>
              restriction.kind === "no_prescribed_overtime" &&
              restriction.start <= result.period.end &&
              restriction.end >= result.period.start,
          )
        ) {
          try {
            const firstMonth = A.PayrollMonth.containing(settlementWindow.activeStart, terms.closingDay);
            let targetContract = 0,
              nonannualCredit = 0;
            const through = today < result.period.end ? today : result.period.end;
            for (let index = 0; index < settlementWindow.activeMonths; index++) {
              const cycleMonth = A.shiftPayrollMonth(firstMonth, index),
                cycleRange = cycleMonth.period(terms.closingDay);
              const cycleProfile =
                profiles.find((record) => record.workplaceId.equals(w.id) && record.month === cycleMonth.value)
                  ?.conditions ?? null;
              const bounds = A.flexSettlementWindow(
                def.flex!,
                cycleMonth,
                terms.closingDay,
                fallbackStart,
                P.CalendarDate.of(owned.start),
                owned.end === "9999-12-31" ? null : P.CalendarDate.of(owned.end),
              );
              const cycleDays = eachDate(cycleRange.start.value, cycleRange.end.value).map((date) => {
                const dateValue = P.CalendarDate.of(date),
                  cal = workCalendar.dayOn(dateValue);
                if (!cal) throw new P.ConflictError("calendar_not_configured");
                if (date >= bounds.activeStart.value && date <= bounds.activeEnd.value) {
                  const futureAssignment = state.assignment.termsOn(dateValue),
                    futureDefinition = system.definitionOn(dateValue);
                  if (
                    !futureAssignment?.workSystemId.equals(system.id) ||
                    JSON.stringify(futureDefinition?.flex) !== JSON.stringify(def.flex)
                  )
                    throw new P.ConflictError("flex_conditions_review_required");
                }
                return {
                  date,
                  standardDaySeconds:
                    A.flexSegmentOn(cycleProfile, date)?.standardDaySeconds ?? def.flex!.standardDaySeconds!.seconds,
                  scheduledHoliday: cal.scheduledHoliday,
                  legalHoliday: cal.legalHoliday,
                  employed: date >= bounds.activeStart.value && date <= bounds.activeEnd.value,
                };
              });
              const conditions = flexAbsenceConditions(bounds.contractContribution, cycleProfile, cycleDays, absences);
              targetContract += conditions.contractSeconds;
              nonannualCredit += conditions.credits
                .filter((credit) => credit.date <= through)
                .reduce((sum, credit) => sum + credit.seconds, 0);
            }
            const annualCredit = usages
              .filter(
                (usage) =>
                  usage.isActive &&
                  usage.date.value >= settlementWindow.activeStart.value &&
                  usage.date.value <= settlementWindow.activeEnd.value &&
                  usage.date.value <= through,
              )
              .reduce((sum, usage) => {
                const profileForDate =
                  profiles.find(
                    (record) =>
                      record.workplaceId.equals(w.id) &&
                      record.conditions &&
                      record.conditions.start <= usage.date.value &&
                      record.conditions.end >= usage.date.value,
                  )?.conditions ?? null;
                const standard =
                  A.flexSegmentOn(profileForDate, usage.date.value)?.standardDaySeconds ??
                  def.flex!.standardDaySeconds!.seconds;
                return (
                  sum +
                  (usage.unit.value === "hours"
                    ? usage.hours!.value * 3600
                    : standard * (usage.unit.value === "half" ? 0.5 : 1))
                );
              }, 0);
            facts.prescribedExcessSeconds = Math.max(
              0,
              engineSystem.settlement.prior.reduce((sum, priorMonth) => sum + priorMonth.actualSeconds, 0) +
                result.flex!.actualSeconds +
                annualCredit +
                nonannualCredit -
                targetContract,
            );
          } catch (error) {
            if (!(error instanceof P.ConflictError || error instanceof P.ValidationError)) throw error;
            result.warnings.push({ code: "work_protection_requires_review", date: result.period.end });
          }
        }
      }
      protectionFacts.set(month.value, facts);
      resultCache.set(month.value, result);
      return result;
    };
    const month = A.PayrollMonth.of(input.month),
      result = await compute(month),
      closed = await tx.closingPeriods.find(t, w.id, month);
    if (protection) {
      const annualStarts = protection.conditions.restrictions
        .filter((r) => r.kind === "overtime_24_150" && r.start <= result.period.end && r.end >= historyStart.value)
        .map((r) => r.annualStart!);
      const earliest = annualStarts.toSorted()[0];
      const capNeedsWorkplaceReview =
        Boolean(earliest) &&
        !workplaceEmploymentPeriods(state.employee, state.employment, w.id).some(
          (span) =>
            span.start <= (earliest! < state.employee.hireDate.value ? state.employee.hireDate.value : earliest!) &&
            span.end >= result.period.end,
        );
      if (earliest && !capNeedsWorkplaceReview) {
        let preceding = month;
        for (let count = 0; count < 12; count++) {
          preceding = previousMonth(preceding, 1);
          const precedingRange = preceding.period(
            rule.termsOn(P.CalendarDate.of(preceding.value + "-01"))?.closingDay ?? A.ClosingDay.endOfMonth(),
          );
          if (precedingRange.end.value < earliest || precedingRange.end.value < state.employee.hireDate.value) break;
          const historical = await compute(preceding);
          if (historical.warnings.some((warning) => warning.code !== "insufficient_break"))
            protectionFacts.delete(preceding.value);
        }
      }
      for (const [resultMonth, computed] of resultCache) {
        if (frozenMonths.has(resultMonth)) continue;
        if (
          capNeedsWorkplaceReview &&
          protection.conditions.restrictions.some(
            (restriction) =>
              restriction.kind === "overtime_24_150" &&
              restriction.start <= computed.period.end &&
              restriction.end >= computed.period.start,
          )
        )
          computed.warnings.push({ code: "work_protection_requires_review", date: computed.period.end });
        const facts = protectionFacts.get(resultMonth);
        if (!facts) continue;
        for (const finding of A.assessWorkProtection(
          protection.conditions,
          facts,
          [...protectionFacts.values()],
          deps.time.dateAt(deps.clock.now(), w.timeZone.value),
        ))
          computed.warnings.push({
            code: finding.code,
            date: finding.date,
            detail: { seconds: finding.seconds, limitSeconds: finding.limitSeconds },
          });
      }
    }
    for (const [resultMonth, computed] of resultCache) capture?.set(resultMonth, computed);

    if ((await tx.revision.read(t)) !== revision) throw new P.ConflictError("calculation_inputs_changed");
    return {
      employeeId: id.value,
      workplaceId: w.id.value,
      month: month.value,
      isClosed: closed?.isClosed ?? false,
      ...result,
    };
  };
  const operations = createAttendanceOperations(deps, report);
  return {
    settings,
    employeeRetirement: createEmployeeRetirementService(deps),
    agreementConditions: createAgreementConditionsService(deps),
    operations,
    payrollHandoff: createPayrollHandoff({
      ...deps,
      exportPayroll: (actor, input) => operations.payroll(actor, input),
    }),
    compliance: createComplianceService(deps, report),
    workProtections: createWorkProtectionService(deps),
    flexConditions: createFlexPeriodConditionsService(deps),
    flexForecast: createFlexForecastService(deps, report),
    supportedScope: deps.supportedScope ?? createSupportedScope(deps),
    laborRecords: deps.retentionPolicy ? createLaborRecords({ ...deps, retentionPolicy: deps.retentionPolicy }) : null,

    clock(actor: Actor) {
      actor.membership.authorize("attendance.view");
      return { now: P.Timestamp.of(deps.clock.now()).value };
    },
    async context(actor: Actor, employeeId: string) {
      const id = P.EmployeeId.of(employeeId);
      actor.membership.authorize("attendance.view", { employeeId: id });
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        e = await tx.employees.findById(t, id);
      if (!e) throw new P.NotFoundError("employee_not_found");
      const now = P.Timestamp.of(deps.clock.now()),
        employment = await tx.employmentHistories.findByEmployee(t, id),
        assignment = await tx.attendanceAssignments.findByEmployee(t, id),
        workplaces = [];
      let currentWorkplaceId: string | null = null;
      let canPunch = false;
      const issues: string[] = [];
      if (!employment) issues.push("employment");
      if (!assignment) issues.push("assignment");
      for (const wid of new Set(employment?.history.entries.map((entry) => entry.value.workplaceId.value) ?? [])) {
        const w = await tx.workplaces.findById(t, P.WorkplaceId.of(wid));
        if (!w) continue;
        const today = P.CalendarDate.of(deps.time.dateAt(now.value, w.timeZone.value)),
          r = await tx.workRules.findByWorkplace(t, w.id),
          cal = await tx.holidayCalendars.findByWorkplace(t, w.id),
          terms = r?.termsOn(today),
          isCurrent = employment?.termsOn(today)?.workplaceId.equals(w.id) ?? false;
        const reference =
            e.retireDate && e.retireDate.isBefore(today)
              ? e.retireDate
              : e.hireDate.isAfter(today)
                ? e.hireDate
                : today,
          month = r?.payrollMonthOf(reference);
        workplaces.push({
          id: w.id.value,
          name: w.name.value,
          timeZone: w.timeZone.value,
          today: today.value,
          defaultMonth: month?.value ?? null,
          closingDay: terms?.closingDay.value ?? null,
        });
        if (isCurrent) {
          currentWorkplaceId = w.id.value;
          const a = assignment?.termsOn(today),
            system = a ? await tx.workSystems.findById(t, a.workSystemId) : null;
          if (!active(e, today)) issues.push("outside_employment");
          if (!a && assignment) issues.push("assignment");
          if (!terms) issues.push("work_rule");
          if (!cal?.patternOn(today)) issues.push("calendar");
          if (a && !system?.definitionOn(today)) issues.push("work_system");
          canPunch = active(e, today) && Boolean(a && terms && cal?.patternOn(today) && system?.definitionOn(today));
          const definition = system?.definitionOn(today);
          if (canPunch && definition?.kind.value === "flex" && terms) {
            try {
              A.requireOperationalWorkplace(w);
              A.requireOperationalRule(terms);
              A.requireOperationalSystem(definition, deps.capabilities);
              const period = A.PayrollMonth.containing(today, terms.closingDay).period(terms.closingDay);
              A.requireFlexForecastPeriod(definition, {
                start: period.start.value,
                end: period.end.value,
                hireDate: e.hireDate.value,
                retireDate: e.retireDate?.value ?? null,
              });
            } catch (error) {
              if (!(error instanceof P.ValidationError)) throw error;
              issues.push("work_system");
              canPunch = false;
            }
          }
          if (deps.supportedScope && !(await deps.supportedScope.check(actor, w.id.value)).confirmed) {
            issues.push("supported_scope");
            canPunch = false;
          }
        }
      }
      const departments = [];
      for (const dep of new Set(
        employment?.history.entries.flatMap((entry) =>
          entry.value.departmentId ? [entry.value.departmentId.value] : [],
        ) ?? [],
      )) {
        const d = await tx.departments.findById(t, P.DepartmentId.of(dep));
        if (d) departments.push({ id: d.id.value, name: d.name.value });
      }
      const systems = [];
      for (const sid of new Set(assignment?.history.entries.map((entry) => entry.value.workSystemId.value) ?? [])) {
        const system = await tx.workSystems.findById(t, A.WorkSystemId.of(sid));
        if (system)
          systems.push({ id: system.id.value, name: system.name.value, kind: system.history.latest.value.kind.value });
      }
      return {
        employeeId: e.id.value,
        employeeName: e.name.value,
        serverTime: now.value,
        currentWorkplaceId,
        canPunch,
        issues: [...new Set(issues)],
        workplaces,
        departments,
        systems,
      };
    },
    async punch(
      actor: Actor,
      key: string,
      input: PunchInput,
      evidence: { ip: string | null; userAgent: string | null },
    ): Promise<PunchDto> {
      const id = actor.membership.employeeId;
      if (!id) throw new P.ForbiddenError("employee_link_required");
      actor.membership.authorize("attendance.punch", { employeeId: id });
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) throw new P.ValidationError("invalid_idempotency_key");
      const kind = A.PunchKind.of(input.kind),
        source = A.PunchSource.of(input.source);
      if (source.value === "correction") throw new P.ValidationError("correction_requires_request");
      const at = P.Timestamp.of(deps.clock.now()),
        occurred = input.occurredAt === null ? at : P.Timestamp.of(input.occurredAt),
        location = input.location === null ? null : A.GeoPoint.of(input.location.lat, input.location.lng);
      const bytes = new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              JSON.stringify(["punch", id.value, kind.value, input.occurredAt, source.value, location]),
            ),
          ),
        ),
        hash = P.Sha256Hex.of([...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")),
        t = actor.membership.tenantId;
      const replay = async (tx: AttendanceUnitOfWork) => {
        const old = await tx.idempotency.find(t, actor.userId, key);
        if (!old) return null;
        if (!old.requestHash.equals(hash)) throw new P.ConflictError("idempotency_key_reused");
        return storedPunch(old.response);
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        const tx = deps.uow.begin(),
          old = await replay(tx);
        if (old) return old;
        if (Math.abs(occurred.value - at.value) > A.ATTENDANCE_LIMITS.punchClockSkewSeconds)
          throw new P.ValidationError("punch_requires_correction_request");
        const revision = await tx.revision.read(t);
        const state = await employeeState(tx, actor, id),
          chosen = await point(tx, actor, state, occurred.value);
        if (deps.supportedScope) await deps.supportedScope.require(actor, chosen.w.id.value);
        const recent = await tx.punches.listByEmployee(
          t,
          id,
          P.Timestamp.of(Math.max(0, occurred.value - 7 * 86400)),
          P.Timestamp.of(occurred.value),
        );
        let open: A.PunchEvent | null = null;
        for (const p of A.PunchLog.of(id, recent).current()) {
          if (p.kind.value === "clock_in") open = p;
          else if (p.kind.value === "clock_out") open = null;
        }
        try {
          const guarded = await guard(tx, actor, chosen.w, chosen.date);
          if (open) {
            const previous = await point(tx, actor, state, open.occurredAt.value),
              r = await tx.workRules.findByWorkplace(t, previous.w.id),
              m = r?.payrollMonthOf(previous.date);
            if (m && `${previous.w.id.value}:${m.value}` !== guarded) await guard(tx, actor, previous.w, previous.date);
          }
          const p = A.PunchEvent.record({
              id: A.PunchEventId.of(deps.ids.next()),
              tenantId: t,
              employeeId: id,
              kind,
              source,
              occurredAt: occurred,
              recordedAt: at,
              evidence: {
                ip: evidence.ip === null ? null : A.IpAddress.of(evidence.ip),
                userAgent: evidence.userAgent === null ? null : A.UserAgent.of(evidence.userAgent),
                location,
              },
            }),
            dto = punchDto(p);
          tx.punches.add(p);
          recordChanges(tx, actor, p);
          tx.idempotency.add(t, {
            key,
            userId: actor.userId,
            requestHash: hash,
            response: JSON.stringify(dto),
            createdAt: at,
          });
          tx.revision.expect(t, revision);
          await tx.commit();
          return dto;
        } catch (error) {
          if (!(error instanceof P.ConflictError) || error.code !== "conflict") throw error;
          const winner = await replay(deps.uow.begin());
          if (winner) return winner;
          if (attempt === 2) throw error;
        }
      }
      throw new P.ConflictError("conflict");
    },
    async punches(actor: Actor, input: { employeeId: string; from: number; to: number }) {
      const id = P.EmployeeId.of(input.employeeId);
      actor.membership.authorize("attendance.view", { employeeId: id });
      const from = P.Timestamp.of(input.from),
        to = P.Timestamp.of(input.to);
      if (to.value < from.value || to.value - from.value > 40 * 86400)
        throw new P.ValidationError("invalid_punch_range");
      const tx = deps.uow.begin();
      if (!(await tx.employees.findById(actor.membership.tenantId, id)))
        throw new P.NotFoundError("employee_not_found");
      return A.PunchLog.of(id, await tx.punches.listByEmployee(actor.membership.tenantId, id, from, to))
        .current()
        .filter((p) => p.occurredAt.value >= from.value && p.occurredAt.value <= to.value)
        .map(punchDto);
    },
    monthly: report,
    async daily(actor: Actor, input: { employeeId: string; workplaceId: string; date: string }) {
      const date = P.CalendarDate.of(input.date),
        id = P.EmployeeId.of(input.employeeId);
      actor.membership.authorize("attendance.view", { employeeId: id });
      const w = P.WorkplaceId.of(input.workplaceId),
        rule = await deps.uow.begin().workRules.findByWorkplace(actor.membership.tenantId, w),
        month = rule?.payrollMonthOf(date);
      if (!month) throw new P.ConflictError("work_rule_not_configured");
      const result = await report(actor, {
        employeeId: input.employeeId,
        workplaceId: input.workplaceId,
        month: month.value,
      });
      return {
        employeeId: result.employeeId,
        workplaceId: result.workplaceId,
        month: result.month,
        date: date.value,
        isClosed: result.isClosed,
        day: result.days.find((d) => d.date === date.value)!,
        warnings: result.warnings.filter((warning) => warning.date === date.value),
      };
    },
  };
}
export type Attendance = ReturnType<typeof createAttendance>;
