import { evaluateAgreement36, type OvertimeLimitRuleProvider } from "@kumibase/attendance-compliance";
import * as A from "@kumibase/attendance-domain";
import type { CalculationResult } from "@kumibase/attendance-engine";
import {
  balanceOn,
  computeLedger,
  scheduleGrants,
  type AnnualLeaveRuleProvider,
  type HoursPerDayChange,
} from "@kumibase/attendance-leave";
import { eachDate, parseLocalDate, startOfLocalDay } from "@kumibase/datetime";
import { recordChanges, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { guardOpenPeriod } from "./closing-guard.ts";
import { createClosingOvertimeReview } from "./closing-overtime.ts";
import { requireHourlyLeaveConversion } from "./hourly-leave-conversion.ts";
import { payrollAbsenceFacts } from "./payroll-absence.ts";
import type { AttendanceUnitOfWork } from "./ports.ts";
import type { SpecialClauseActivation } from "./special-clause-activation.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";

export type ReportInput = { employeeId: string; workplaceId: string; month: string };
export type MonthlyAttendance = CalculationResult & ReportInput & { isClosed: boolean };
export type OperationRules = {
  annualLeave: (profile: { sme: boolean; specialMeasureWorkplace: boolean }) => AnnualLeaveRuleProvider;
  absence: (
    kind: string,
    date: string,
    options: { paid: boolean; companyDeemsAttendance?: boolean },
  ) => {
    kind: string;
    attendanceTreatment: A.AttendanceTreatment;
    paid: boolean;
    reference: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  };
  overtime: (profile: { sme: boolean; specialMeasureWorkplace: boolean }) => OvertimeLimitRuleProvider;
};
export type RequestInput = {
  employeeId: string;
  date: string;
  type: "punch_correction" | "leave" | "break_waiver";
  reason: string;
  steps?: number | undefined;
  corrections?: { target: string | null; kind: string; at: number | null }[] | undefined;
  unit?: string | undefined;
  hours?: number | null | undefined;
  idempotencyKey?: string | undefined;
};
const requestDto = (r: A.AttendanceRequest) => ({
  id: r.id.value,
  employeeId: r.employeeId.value,
  requestedBy: r.requestedBy.value,
  date: r.payload.date.value,
  type: r.payload.type.value,
  status: r.status.value,
  reason: r.reason?.value ?? null,
  steps: r.requiredSteps.value,
  currentStep: r.currentStep,
  version: r.version.value,
  createdAt: r.createdAt.value,
  corrections: r.payload.corrections.map((c) => ({
    target: c.target?.value ?? null,
    kind: c.kind.value,
    at: c.at?.value ?? null,
  })),
  leave: r.payload.leave ? { unit: r.payload.leave.unit.value, hours: r.payload.leave.hours?.value ?? null } : null,
  decisions: r.decisions.map((d) => ({
    step: d.step,
    by: d.decidedBy.value,
    decision: d.decision.value,
    comment: d.comment?.value ?? null,
    at: d.decidedAt.value,
  })),
});
const grantDto = (g: A.LeaveGrant) => ({
  id: g.id.value,
  date: g.date.value,
  days: g.days.value,
  expiresOn: g.expiresOn.value,
});
const usageDto = (u: A.LeaveUsage) => ({
  id: u.id.value,
  date: u.date.value,
  unit: u.unit.value,
  hours: u.hours?.value ?? null,
  origin: u.origin.value,
  cancelledAt: u.cancelledAt?.value ?? null,
});
const absenceDto = (a: A.AbsenceRecord) => ({
  id: a.id.value,
  employeeId: a.employeeId.value,
  start: a.start.value,
  end: a.end.value,
  unit: a.unit,
  secondsPerDay: a.secondsPerDay,
  kind: a.policy.kind,
  paid: a.policy.paid,
  attendanceTreatment: a.policy.attendanceTreatment,
  contractTreatment: a.policy.contractTreatment ?? null,
  reference: a.policy.reference,
  cancelledAt: a.cancelledAt?.value ?? null,
});
const agreementDto = (a: A.OvertimeAgreement) => ({
  ...a.toEngine(),
  workplaceId: a.workplaceId.value,
  periodEnd: a.periodEnd.value,
  filedOn: a.filedOn?.value ?? null,
  version: a.version.value,
});
const hash = async (text: string) =>
  P.Sha256Hex.of(
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
  );
type CsvCell = string | number | boolean | null | undefined;
const csv = (rows: readonly (readonly CsvCell[])[]) =>
  "\uFEFF" +
  rows
    .map((row) =>
      row
        .map((cell) => {
          const raw = String(cell ?? "");
          // Spreadsheet formula injection is prevented even for an employee-controlled name.
          const value = /^[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
          return '"' + value.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n") +
  "\r\n";

export function createAttendanceOperations(
  deps: AttendanceDeps,
  reports: (a: Actor, i: ReportInput) => Promise<MonthlyAttendance>,
) {
  const now = () => P.Timestamp.of(deps.clock.now());
  const rules = () => {
    if (!deps.operationRules) throw new P.ConflictError("labor_rules_not_configured");
    return deps.operationRules;
  };
  const reviewOvertime = createClosingOvertimeReview(deps, reports, (p) => rules().overtime(p));
  const employee = async (tx: AttendanceUnitOfWork, actor: Actor, raw: string) => {
    const e = await tx.employees.findById(actor.membership.tenantId, P.EmployeeId.of(raw));
    if (!e) throw new P.NotFoundError("employee_not_found");
    return e;
  };
  const atWorkplace = async (tx: AttendanceUnitOfWork, actor: Actor, e: P.Employee, date: P.CalendarDate) => {
    const t = actor.membership.tenantId;
    const employment = await tx.employmentHistories.findByEmployee(t, e.id),
      terms = employment?.termsOn(date);
    if (!terms) throw new P.ConflictError("employment_not_effective");
    const w = await tx.workplaces.findById(t, terms.workplaceId);
    if (!w) throw new P.ConflictError("workplace_not_configured");
    return w;
  };
  const profile = async (tx: AttendanceUnitOfWork, actor: Actor, w: P.Workplace) => {
    const tenant = await tx.tenants.findById(actor.membership.tenantId);
    if (!tenant) throw new P.NotFoundError("tenant_not_found");
    return { sme: tenant.size.isSme, specialMeasureWorkplace: w.specialMeasure };
  };
  // A correction can affect next week's classification and the following five 36 windows.
  // Require explicit reopening of any dependent closing; never silently rewrite a later confirmed result.
  const guardDates = async (
    tx: AttendanceUnitOfWork,
    actor: Actor,
    e: P.Employee,
    dates: readonly P.CalendarDate[],
  ) => {
    const seen = new Set<string>();
    for (const d of dates) {
      if (d.isBefore(e.hireDate) || (e.retireDate && d.isAfter(e.retireDate)))
        throw new P.ValidationError("outside_employment");
      const w = await atWorkplace(tx, actor, e, d),
        rule = await tx.workRules.findByWorkplace(actor.membership.tenantId, w.id);
      const month = rule?.payrollMonthOf(d);
      if (!month) throw new P.ConflictError("work_rule_not_configured");
      const key = `${w.id.value}:${month.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // 年休の2年の残高・充当と36協定の後続判定を、確定版へ黙って波及させない。
      for (let n = 1; n <= 24; n++) {
        const index = month.year * 12 + month.month - 1 + n;
        const following = A.PayrollMonth.from(Math.floor(index / 12), (index % 12) + 1);
        if ((await tx.closingPeriods.find(actor.membership.tenantId, w.id, following))?.isClosed)
          throw new P.ConflictError("dependent_period_closed", `先に ${following.value} の締めを解除してください`);
      }
      await guardOpenPeriod(tx, actor.membership.tenantId, w.id, d, deps.ids);
    }
  };
  const leaveContext = async (
    tx: AttendanceUnitOfWork,
    actor: Actor,
    e: P.Employee,
    on: P.CalendarDate,
    forHourly = false,
  ) => {
    const t = actor.membership.tenantId,
      w = await atWorkplace(tx, actor, e, on);
    const assignment = await tx.attendanceAssignments.findByEmployee(t, e.id),
      terms = assignment?.termsOn(on);
    if (!assignment || !terms) throw new P.ConflictError("attendance_not_effective");
    if (terms.leaveGrantMethod.kind !== "hire_date") throw new P.ConflictError("advanced_leave_grant_support_pending");
    const grants = await tx.leaveGrants.listByEmployee(t, e.id),
      usages = await tx.leaveUsages.listByEmployee(t, e.id);
    if (forHourly && !terms.hourlyLeaveAgreement) throw new P.ConflictError("hourly_leave_agreement_required");
    if (forHourly && terms.hourlyLeaveAgreement?.unitHours === null)
      throw new P.ConflictError("hourly_leave_unit_requires_review");
    for (const usage of usages) {
      if (usage.isActive && usage.unit.value === "hours" && !assignment.termsOn(usage.date)?.hourlyLeaveAgreement)
        throw new P.ConflictError("hourly_leave_agreement_history_missing");
    }
    const systems = new Map<string, A.WorkSystem>();
    for (const entry of assignment.history.entries) {
      if (systems.has(entry.value.workSystemId.value)) continue;
      const system = await tx.workSystems.findById(t, entry.value.workSystemId);
      if (!system) throw new P.ConflictError("work_system_not_configured");
      systems.set(system.id.value, system);
    }
    const definitionOn = (date: P.CalendarDate) => {
      const at = assignment.termsOn(date);
      const def = at ? systems.get(at.workSystemId.value)?.definitionOn(date) : null;
      if (!def) throw new P.ConflictError("leave_schedule_history_incomplete");
      return def;
    };
    const secondsOf = (schedule: A.DaySchedule) =>
      schedule.engine.end - schedule.engine.start - schedule.engine.breakSeconds;
    const standardOf = (def: A.WorkSystemDefinition): number => {
      if (def.kind.value === "monthly_variable") throw new P.ConflictError("variable_leave_requires_agreement_average");
      if (def.flex) {
        const standard = def.flex.standardDaySeconds?.seconds;
        if (!standard) throw new P.ConflictError("leave_day_schedule_required");
        return standard;
      }
      const standard = def.schedule ? secondsOf(def.schedule) : 0;
      if (!standard) throw new P.ConflictError("leave_day_schedule_required");
      return standard;
    };
    const periodProfiles = await tx.flexPeriodConditions.listLatest(t, e.id);
    const employmentHistory = await tx.employmentHistories.findByEmployee(t, e.id);
    const segmentOn = (raw: string) => {
      const workplace = employmentHistory?.termsOn(P.CalendarDate.of(raw))?.workplaceId;
      const periodProfile = periodProfiles.find(
        (p) =>
          p.workplaceId.equals(workplace ?? w.id) &&
          p.conditions &&
          p.conditions.start <= raw &&
          p.conditions.end >= raw,
      );
      return A.flexSegmentOn(periodProfile?.conditions ?? null, raw);
    };
    const effectiveStandardOf = (raw: string) =>
      segmentOn(raw)?.standardDaySeconds ?? standardOf(definitionOn(P.CalendarDate.of(raw)));
    const def = definitionOn(on),
      standard = effectiveStandardOf(on.value);
    const dates = [
      ...new Set([
        e.hireDate.value,
        ...periodProfiles.flatMap((p) =>
          p.conditions
            ? p.conditions.segments
                .map((s) => s.start)
                .concat([p.conditions.start, P.CalendarDate.of(p.conditions.end).plusDays(1).value])
            : [],
        ),
        ...assignment.history.entries.map((entry) => entry.effectiveFrom.value),
        ...[...systems.values()].flatMap((system) => system.history.entries.map((entry) => entry.effectiveFrom.value)),
      ]),
    ]
      .toSorted()
      .filter((date) => date >= e.hireDate.value && (!e.retireDate || date <= e.retireDate.value));
    const hoursPerDayHistory: HoursPerDayChange[] = [];
    const unitHoursHistory: { effectiveFrom: string; unitHours: number | null }[] = [];
    for (const raw of dates) {
      const date = P.CalendarDate.of(raw),
        agreement = assignment.termsOn(date)?.hourlyLeaveAgreement;
      requireHourlyLeaveConversion(definitionOn(date), agreement ?? null, segmentOn(raw)?.standardDaySeconds);
      const hoursPerDay = segmentOn(raw)
        ? Math.ceil(effectiveStandardOf(raw) / 3600)
        : (agreement?.hoursPerDay ?? Math.ceil(standardOf(definitionOn(date)) / 3600));
      if (hoursPerDayHistory.at(-1)?.hoursPerDay !== hoursPerDay)
        hoursPerDayHistory.push({ effectiveFrom: raw, hoursPerDay });
      const unitHours = agreement?.unitHours ?? null;
      if (!unitHoursHistory.length || unitHoursHistory.at(-1)?.unitHours !== unitHours)
        unitHoursHistory.push({ effectiveFrom: raw, unitHours });
    }
    const rule = await tx.workRules.findByWorkplace(t, w.id),
      calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
    if (!rule || !calendar) throw new P.ConflictError("calendar_not_configured");
    const overrides = await tx.calendarOverrides.listByWorkplace(t, w.id, on, on);
    const day = new A.WorkCalendar(rule, calendar, overrides, deps.holidays).dayOn(on);
    if (!day) throw new P.ConflictError("calendar_not_effective");
    const schedule = def.kind.value === "fixed" ? def.scheduleOn(on.weekday) : null;
    const periodMonth = rule.payrollMonthOf(on);
    const periodConditions =
      def.kind.value === "flex" && periodMonth
        ? ((await tx.flexPeriodConditions.find(t, e.id, w.id, periodMonth.value))?.conditions ?? null)
        : null;
    const segment = A.flexSegmentOn(periodConditions, on.value);
    const protection = await tx.workProtections.latest(t, e.id);
    const protectedNoWork =
      protection?.conditions.restrictions.some(
        (r) => r.kind === "no_work" && r.start <= on.value && r.end >= on.value,
      ) ?? false;
    const isWorkingDay =
      !day.scheduledHoliday &&
      !segment?.suspended &&
      !protectedNoWork &&
      (def.kind.value === "flex" || schedule !== null);
    const yearStarts: string[] = [];
    const monthDays = new Set(
      assignment.history.entries.flatMap((entry) =>
        entry.value.hourlyLeaveAgreement ? [entry.value.hourlyLeaveAgreement.yearStartMonthDay] : [],
      ),
    );
    if (monthDays.size > 1) throw new P.ConflictError("hourly_year_change_requires_review");
    const monthDay = [...monthDays][0];
    if (monthDay) {
      const recordDates = [
        on.value,
        ...grants.map((grant) => grant.date.value),
        ...usages.map((usage) => usage.date.value),
      ];
      const firstYear = Math.min(...recordDates.map((date) => parseLocalDate(date).year)) - 1;
      const lastYear = Math.max(...recordDates.map((date) => parseLocalDate(date).year));
      for (let year = firstYear; year <= lastYear; year++) yearStarts.push(`${year}-${monthDay}`);
    }
    const law = rules().annualLeave(await profile(tx, actor, w));
    const grantClassOn = (raw: string) => {
      const at = assignment.termsOn(P.CalendarDate.of(raw));
      if (!at) throw new P.ConflictError("leave_schedule_history_incomplete");
      return at.leaveGrantClass.value;
    };
    const statutoryGrantClassOn = (raw: string): A.LeaveGrantClass["value"] => {
      const at = assignment.termsOn(P.CalendarDate.of(raw));
      if (!at) throw new P.ConflictError("leave_schedule_history_incomplete");
      const weeklyDays = at.weeklyWorkdays?.value ?? null,
        annualDays = at.annualWorkdays,
        weeklySeconds = at.weeklyContractSeconds;
      // Either threshold independently establishes full statutory entitlement; do not invent unknown hours.
      if (
        (weeklyDays !== null && weeklyDays >= 5) ||
        (annualDays !== null && annualDays >= 217) ||
        (weeklySeconds !== null && weeklySeconds >= 30 * 3600)
      )
        return "full";
      if (weeklySeconds === null) throw new P.ConflictError("leave_qualification_hours_required");
      return A.LeaveQualification.of({ weeklySeconds, weeklyWorkdays: weeklyDays, annualWorkdays: annualDays })
        .minimumClass;
    };
    return {
      w,
      terms,
      standard,
      scheduledSeconds: schedule ? secondsOf(schedule) : standard,
      hoursPerDay: segmentOn(on.value)
        ? Math.ceil(standard / 3600)
        : (terms.hourlyLeaveAgreement?.hoursPerDay ?? Math.ceil(standard / 3600)),
      hoursPerDayHistory,
      unitHours: terms.hourlyLeaveAgreement?.unitHours ?? null,
      unitHoursHistory,
      yearStarts,
      grants,
      usages,
      law,
      isWorkingDay,
      grantClassOn,
      statutoryGrantClassOn,
    };
  };
  const validateLeave = async (tx: AttendanceUnitOfWork, actor: Actor, e: P.Employee, usage: A.LeaveUsage) => {
    const absences = await tx.absences.listByEmployee(actor.membership.tenantId, e.id);
    if (absences.some((a) => a.isActive && a.covers(usage.date) && (a.unit === "day" || usage.unit.value === "day")))
      throw new P.ConflictError("absence_leave_overlap");
    const c = await leaveContext(tx, actor, e, usage.date, usage.unit.value === "hours");
    if (usage.unit.value === "hours" && usage.hours!.value % c.unitHours! !== 0)
      throw new P.ValidationError("hourly_leave_unit_mismatch");
    if (usage.date.isBefore(e.hireDate) || (e.retireDate && usage.date.isAfter(e.retireDate)))
      throw new P.ValidationError("outside_employment");
    if (!c.isWorkingDay) throw new P.ValidationError("leave_requires_scheduled_workday");
    const all = [...c.usages.filter((u) => u.isActive), usage];
    const amount = (u: A.LeaveUsage) =>
      u.unit.value === "day" ? 1 : u.unit.value === "half" ? 0.5 : ((u.hours?.value ?? 0) * 3600) / c.scheduledSeconds;
    if (all.filter((u) => u.date.equals(usage.date)).reduce((s, u) => s + amount(u), 0) > 1)
      throw new P.ValidationError("overlapping_leave_usage");
    const ledger = computeLedger({
      grants: c.grants.map((g) => g.toEngine()),
      usages: all.map((u) => u.toEngine()),
      hoursPerDay: c.hoursPerDay,
      hoursPerDayHistory: c.hoursPerDayHistory,
      unitHours: c.unitHours,
      unitHoursHistory: c.unitHoursHistory,
      yearStarts: c.yearStarts,
      rules: c.law,
    });
    if (ledger.errors.length) throw new P.ConflictError(ledger.errors[0]!.code);
  };
  const loadRequest = async (tx: AttendanceUnitOfWork, actor: Actor, raw: string) => {
    const r = await tx.requests.findById(actor.membership.tenantId, A.AttendanceRequestId.of(raw));
    if (!r) throw new P.NotFoundError("request_not_found");
    return r;
  };
  const approvalCapacity = async (tx: AttendanceUnitOfWork, actor: Actor, e: P.Employee) => {
    const users = new Set<string>();
    for (const membership of await tx.memberships.listByTenant(actor.membership.tenantId)) {
      if (!membership.isActive || membership.userId.equals(actor.userId) || membership.employeeId?.equals(e.id))
        continue;
      try {
        membership.authorize("attendance.request.approve", { employeeId: e.id });
        users.add(membership.userId.value);
      } catch (error) {
        if (!(error instanceof P.ForbiddenError)) throw error;
      }
    }
    return users.size;
  };
  return {
    async requestComparison(actor: Actor, id: string) {
      const tx = deps.uow.begin(),
        r = await loadRequest(tx, actor, id);
      actor.membership.authorize("attendance.view", { employeeId: r.employeeId });
      return Promise.all(
        r.payload.corrections.map(async (c) => {
          const prior = c.target ? await tx.punches.findById(actor.membership.tenantId, r.employeeId, c.target) : null;
          return {
            target: c.target?.value ?? null,
            beforeAt: prior?.occurredAt.value ?? null,
            beforeKind: prior?.kind.value ?? null,
            afterAt: c.at?.value ?? null,
            afterKind: c.kind.value,
          };
        }),
      );
    },
    async approvalCapacity(actor: Actor, employeeId: string) {
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, employeeId);
      actor.membership.authorize("attendance.view", { employeeId: e.id });
      return { employeeId: e.id.value, available: await approvalCapacity(tx, actor, e) };
    },
    async requests(actor: Actor, employeeId?: string) {
      const tx = deps.uow.begin();
      if (!employeeId) {
        actor.membership.authorize("attendance.request.approve");
        return (await tx.requests.listPending(actor.membership.tenantId)).map(requestDto);
      }
      const e = await employee(tx, actor, employeeId);
      actor.membership.authorize("attendance.view", { employeeId: e.id });
      return (await tx.requests.listByEmployee(actor.membership.tenantId, e.id)).map(requestDto);
    },
    async submit(actor: Actor, input: RequestInput) {
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const e = await employee(tx, actor, input.employeeId),
        date = P.CalendarDate.of(input.date);
      if (actor.membership.employeeId?.equals(e.id))
        actor.membership.authorize("attendance.request.submit", { employeeId: e.id });
      else actor.membership.authorize("attendance.manage");
      const key = input.idempotencyKey ? `attendance-request:${input.idempotencyKey}` : null;
      if (input.idempotencyKey && !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey))
        throw new P.ValidationError("invalid_idempotency_key");
      const requestHash = await hash(
        JSON.stringify([
          input.employeeId,
          input.date,
          input.type,
          input.reason,
          input.steps ?? 1,
          input.corrections ?? [],
          input.unit ?? null,
          input.hours ?? null,
        ]),
      );
      const replay = async (unit: AttendanceUnitOfWork) => {
        if (!key) return null;
        const prior = await unit.idempotency.find(t, actor.userId, key);
        if (!prior) return null;
        if (!prior.requestHash.equals(requestHash)) throw new P.ConflictError("idempotency_key_reused");
        const stored: unknown = JSON.parse(prior.response);
        if (!stored || typeof stored !== "object" || !("requestId" in stored) || typeof stored.requestId !== "string")
          throw new P.ValidationError("invalid_request_replay");
        return requestDto(await loadRequest(unit, actor, stored.requestId));
      };
      const previous = await replay(tx);
      if (previous) return previous;
      if ((await approvalCapacity(tx, actor, e)) < (input.steps ?? 1))
        throw new P.ConflictError("approval_route_unavailable");
      if (date.isBefore(e.hireDate) || (e.retireDate && date.isAfter(e.retireDate)))
        throw new P.ValidationError("outside_employment");
      const reason = A.Reason.of(input.reason);
      let payload: A.RequestPayload;
      if (input.type === "punch_correction")
        payload = A.RequestPayload.punchCorrection(
          date,
          (input.corrections ?? []).map((c) => ({
            target: c.target ? A.PunchEventId.of(c.target) : null,
            kind: A.PunchKind.of(c.kind),
            at: c.at === null ? null : P.Timestamp.of(c.at),
          })),
        );
      else if (input.type === "leave")
        payload = A.RequestPayload.leave(
          date,
          A.LeaveUnit.of(input.unit ?? "day"),
          input.hours == null ? null : A.LeaveHours.of(input.hours),
        );
      else payload = A.RequestPayload.breakWaiver(date);
      if (payload.leave) {
        const context = await leaveContext(tx, actor, e, date, payload.leave.unit.value === "hours");
        if (!context.isWorkingDay) throw new P.ValidationError("leave_requires_scheduled_workday");
      }
      if (payload.leave?.unit.value === "hours") {
        const context = await leaveContext(tx, actor, e, date, true);
        if (payload.leave.hours!.value % context.unitHours! !== 0)
          throw new P.ValidationError("hourly_leave_unit_mismatch");
      }
      const affectedDates = [date];
      if (payload.type.value === "punch_correction") {
        const workplace = await atWorkplace(tx, actor, e, date);
        for (const correction of payload.corrections) {
          if (correction.at && correction.at.value > now().value) throw new P.ValidationError("punch_in_future");
          if (correction.at)
            affectedDates.push(P.CalendarDate.of(deps.time.dateAt(correction.at.value, workplace.timeZone.value)));
          if (correction.target) {
            const target = await tx.punches.findById(t, e.id, correction.target);
            if (!target) throw new P.NotFoundError("punch_not_found");
            affectedDates.push(P.CalendarDate.of(deps.time.dateAt(target.occurredAt.value, workplace.timeZone.value)));
          }
        }
      }
      await guardDates(tx, actor, e, affectedDates);
      const r = A.AttendanceRequest.submit({
        id: A.AttendanceRequestId.of(deps.ids.next()),
        tenantId: t,
        employeeId: e.id,
        requestedBy: actor.userId,
        payload,
        reason,
        requiredSteps: A.ApprovalSteps.of(input.steps ?? 1),
        now: now(),
      });
      tx.requests.add(r);
      recordChanges(tx, actor, r);
      if (key)
        tx.idempotency.add(t, {
          key,
          userId: actor.userId,
          requestHash,
          response: JSON.stringify({ requestId: r.id.value }),
          createdAt: now(),
        });
      tx.revision.expect(t, revision);
      try {
        await tx.commit();
      } catch (error) {
        if (error instanceof P.ConflictError) {
          const winner = await replay(deps.uow.begin());
          if (winner) return winner;
        }
        throw error;
      }
      return requestDto(r);
    },
    async decide(
      actor: Actor,
      input: {
        requestId: string;
        expectedVersion: number;
        decision: "approve" | "reject" | "withdraw";
        comment?: string | null;
      },
    ) {
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const r = await loadRequest(tx, actor, input.requestId);
      if (r.version.value !== input.expectedVersion) throw new P.ConflictError("stale_version");
      if (input.decision !== "withdraw")
        actor.membership.authorize("attendance.request.approve", { employeeId: r.employeeId });
      if (input.decision === "approve" && actor.membership.employeeId?.equals(r.employeeId))
        throw new P.ForbiddenError("self_approval");
      const stamp = now(),
        comment = input.comment ? A.Comment.of(input.comment) : null;
      if (input.decision === "withdraw") r.withdraw({ by: actor.userId, now: stamp });
      else if (input.decision === "reject") r.reject({ by: actor.userId, comment, now: stamp });
      else r.approve({ by: actor.userId, comment, now: stamp });
      // Approval state and decision rows must precede effects checked by DB triggers, in the same commit.
      tx.requests.update(r);
      const e = await employee(tx, actor, r.employeeId.value);
      const dates = [r.payload.date];
      if (r.isApproved && r.payload.type.value === "punch_correction") {
        const w = await atWorkplace(tx, actor, e, r.payload.date);
        const offset = deps.time.offsetAt(stamp.value, w.timeZone.value);
        const times = r.payload.corrections.flatMap((i) => (i.at ? [i.at.value] : []));
        const start = Math.max(0, Math.min(startOfLocalDay(r.payload.date.plusDays(-7).value, offset), ...times));
        const end = Math.max(startOfLocalDay(r.payload.date.plusDays(2).value, offset), ...times);
        if (end - start > 70 * 86400) throw new P.ValidationError("correction_range_too_large");
        const log = A.PunchLog.of(
          e.id,
          await tx.punches.listByEmployee(t, e.id, P.Timestamp.of(start), P.Timestamp.of(end)),
        );
        for (const item of r.payload.corrections) {
          if (item.at && item.at.value > stamp.value) throw new P.ValidationError("punch_in_future");
          const target = item.target ? log.requireCurrent(item.target) : null;
          if (target) dates.push(P.CalendarDate.of(deps.time.dateAt(target.occurredAt.value, w.timeZone.value)));
          if (item.at) dates.push(P.CalendarDate.of(deps.time.dateAt(item.at.value, w.timeZone.value)));
          const p = item.at
            ? A.PunchEvent.correct({
                id: A.PunchEventId.of(deps.ids.next()),
                target,
                tenantId: t,
                employeeId: e.id,
                kind: item.kind,
                occurredAt: item.at,
                recordedAt: stamp,
                requestId: r.id,
              })
            : target
              ? A.PunchEvent.void({
                  id: A.PunchEventId.of(deps.ids.next()),
                  target,
                  recordedAt: stamp,
                  requestId: r.id,
                })
              : null;
          if (!p) throw new P.ValidationError("invalid_correction");
          tx.punches.add(p);
          recordChanges(tx, actor, p);
        }
      }
      if (r.isApproved && r.payload.leave) {
        const usage = A.LeaveUsage.take({
          id: A.LeaveUsageId.of(deps.ids.next()),
          tenantId: t,
          employeeId: e.id,
          date: r.payload.date,
          unit: r.payload.leave.unit,
          hours: r.payload.leave.hours,
          origin: A.LeaveOrigin.of("request"),
          requestId: r.id,
          createdAt: stamp,
        });
        await validateLeave(tx, actor, e, usage);
        tx.leaveUsages.add(usage);
        recordChanges(tx, actor, usage);
      }
      await guardDates(tx, actor, e, dates);
      recordChanges(tx, actor, r);
      tx.revision.expect(t, revision);
      await tx.commit();
      return { ...requestDto(r), version: r.version.value + 1 };
    },
    async leave(actor: Actor, input: { employeeId: string; asOf: string }) {
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, input.employeeId),
        on = P.CalendarDate.of(input.asOf);
      actor.membership.authorize("leave.view", { employeeId: e.id });
      const c = await leaveContext(tx, actor, e, on);
      const ledger = computeLedger({
        grants: c.grants.map((g) => g.toEngine()),
        usages: c.usages.filter((u) => u.isActive).map((u) => u.toEngine()),
        hoursPerDay: c.hoursPerDay,
        hoursPerDayHistory: c.hoursPerDayHistory,
        unitHours: c.unitHours,
        unitHoursHistory: c.unitHoursHistory,
        yearStarts: c.yearStarts,
        rules: c.law,
        asOf: on.value,
      });
      const projectedAsOf = ledger.reservations.at(-1)?.date ?? on.value;
      return {
        employeeId: e.id.value,
        asOf: on.value,
        balance: balanceOn(ledger, on.value),
        grants: c.grants.map(grantDto),
        usages: c.usages.map(usageDto),
        errors: ledger.errors,
        reservations: ledger.reservations,
        projectedAsOf,
        projectedBalance: balanceOn(ledger, projectedAsOf),
        conversionAdjustments: ledger.conversionAdjustments.filter((adjustment) => adjustment.date <= on.value),
        obligations: c.grants
          .filter((g) => !g.date.isAfter(on))
          .map((g) => {
            const statutoryPlan = scheduleGrants({
              hireDate: e.hireDate.value,
              until: g.date.value,
              method: c.terms.leaveGrantMethod.engine,
              grantClass: c.statutoryGrantClassOn(g.date.value),
              grantClassOn: c.statutoryGrantClassOn,
              rules: c.law,
            }).find((plan) => plan.date === g.date.value);
            if (!statutoryPlan) throw new P.ConflictError("leave_grant_schedule_review_required");
            if (statutoryPlan.days > g.days.value) throw new P.ConflictError("leave_grant_below_entitlement");
            const o = A.LeaveObligation.assess({
              statutoryGrantDays: statutoryPlan.days,
              grant: g,
              grants: c.grants,
              usages: c.usages,
              hoursPerDay: c.hoursPerDay,
              hoursPerDayHistory: c.hoursPerDayHistory,
              unitHours: c.unitHours,
              unitHoursHistory: c.unitHoursHistory,
              yearStarts: c.yearStarts,
              rules: c.law,
              on,
            });
            return {
              grantId: g.id.value,
              deadline: o.deadline.value,
              required: o.requiredDays,
              taken: o.takenDays,
              remaining: o.remainingDays,
              status: o.status,
            };
          }),
        dueGrants: scheduleGrants({
          hireDate: e.hireDate.value,
          until: on.value,
          method: c.terms.leaveGrantMethod.engine,
          grantClass: c.terms.leaveGrantClass.value,
          grantClassOn: c.grantClassOn,
          rules: c.law,
        }).filter((g) => !c.grants.some((x) => x.date.value === g.date)),
      };
    },
    async grant(
      actor: Actor,
      input: { employeeId: string; date: string; days: number; reason: string; attended: number; workdays: number },
    ) {
      actor.membership.authorize("leave.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const e = await employee(tx, actor, input.employeeId),
        on = P.CalendarDate.of(input.date);
      const c = await leaveContext(tx, actor, e, on);
      const plans = scheduleGrants({
        hireDate: e.hireDate.value,
        until: on.value,
        method: c.terms.leaveGrantMethod.engine,
        grantClass: c.terms.leaveGrantClass.value,
        grantClassOn: c.grantClassOn,
        rules: c.law,
      });
      if (on.isBefore(e.hireDate) || (e.retireDate && on.isAfter(e.retireDate)))
        throw new P.ValidationError("outside_employment");
      const plan = plans.find((p) => p.date === on.value);
      if (!plan || input.days < plan.days) throw new P.ValidationError("leave_grant_below_entitlement");
      const attendance = A.AttendanceRatio.of(input.attended, input.workdays);
      const review = A.LeaveEligibilityReview.of({
        attendance,
        eligible: true,
        reason: A.Reason.of(input.reason),
        rules: c.law,
        on,
      });
      const g = A.LeaveGrant.grant({
        id: A.LeaveGrantId.of(deps.ids.next()),
        tenantId: t,
        employeeId: e.id,
        date: on,
        days: A.LeaveDays.of(input.days),
        expiresOn: P.CalendarDate.of(plan.expiresOn),
        source: A.LeaveGrantSource.of("manual"),
        attendance: review.attendance,
        createdAt: now(),
      });
      await guardDates(tx, actor, e, [on]);
      tx.leaveGrants.add(g);
      recordChanges(tx, actor, g);
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of("leave.review"),
            subject: P.AuditSubject.ref("employee", e.id),
            occurredAt: now(),
            data: P.AuditData.of({
              reason: input.reason,
              grantId: g.id.value,
              attended: input.attended,
              workdays: input.workdays,
            }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(t, revision);
      await tx.commit();
      return grantDto(g);
    },
    async cancelLeave(actor: Actor, input: { usageId: string; reason: string }) {
      actor.membership.authorize("leave.manage");
      A.Reason.of(input.reason);
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const u = await tx.leaveUsages.findById(t, A.LeaveUsageId.of(input.usageId));
      if (!u) throw new P.NotFoundError("leave_usage_not_found");
      const e = await employee(tx, actor, u.employeeId.value);
      await guardDates(tx, actor, e, [u.date]);
      u.cancel(now());
      tx.leaveUsages.saveCancellation(u);
      recordChanges(tx, actor, u);
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of("leave.cancel_reason"),
            subject: P.AuditSubject.ref("employee", e.id),
            occurredAt: now(),
            data: P.AuditData.of({ usageId: u.id.value, reason: input.reason }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(t, revision);
      await tx.commit();
      return usageDto(u);
    },
    async absences(actor: Actor, employeeId: string) {
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, employeeId);
      actor.membership.authorize("leave.view", { employeeId: e.id });
      const protection = await tx.workProtections.latest(actor.membership.tenantId, e.id);
      return (await tx.absences.listByEmployee(actor.membership.tenantId, e.id)).map((record) =>
        Object.assign(absenceDto(record), {
          managedByWorkProtection: record.id.value === protection?.maternityAbsenceId?.value,
        }),
      );
    },
    async recordAbsence(
      actor: Actor,
      input: {
        employeeId: string;
        start: string;
        end: string;
        kind: string;
        paid: boolean;
        companyDeemsAttendance: boolean;
        reference: string;
        unit: "day" | "hours";
        secondsPerDay: number | null;
        contractTreatment?: A.FlexAbsenceTreatment | null | undefined;
      },
    ) {
      actor.membership.authorize("leave.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const e = await employee(tx, actor, input.employeeId),
        start = P.CalendarDate.of(input.start),
        end = P.CalendarDate.of(input.end);
      if (end.isBefore(start) || P.CalendarDate.of(start.value).plusDays(366).isBefore(end))
        throw new P.ValidationError("invalid_absence_period");
      if (start.isBefore(e.hireDate) || (e.retireDate && end.isAfter(e.retireDate)))
        throw new P.ValidationError("outside_employment");
      if (input.kind === "maternity" && input.unit !== "day") throw new P.ValidationError("invalid_absence_unit");
      const policy = rules().absence(input.kind, start.value, {
        paid: input.paid,
        companyDeemsAttendance: input.companyDeemsAttendance,
      });
      const ref = A.Reason.of(input.reference);
      const existing = await tx.absences.listByEmployee(t, e.id),
        usages = await tx.leaveUsages.listByEmployee(t, e.id);
      if (
        usages.some(
          (u) =>
            u.isActive &&
            !u.date.isBefore(start) &&
            !u.date.isAfter(end) &&
            (input.unit === "day" || u.unit.value === "day"),
        )
      )
        throw new P.ConflictError("absence_leave_overlap");
      if (
        existing.some(
          (a) =>
            a.isActive && (a.unit === "day" || input.unit === "day") && !a.start.isAfter(end) && !start.isAfter(a.end),
        )
      )
        throw new P.ConflictError("overlapping_absence");
      if (input.unit === "hours") {
        if (input.secondsPerDay === null) throw new P.ValidationError("invalid_absence_unit");
        const seconds = P.requireInteger(input.secondsPerDay, "absence_seconds_per_day", 3600, 86400);
        const employment = await tx.employmentHistories.findByEmployee(t, e.id),
          assignmentHistory = await tx.attendanceAssignments.findByEmployee(t, e.id);
        const periodProfiles = await tx.flexPeriodConditions.listLatest(t, e.id),
          systemCache = new Map<string, A.WorkSystem>(),
          calendarCache = new Map<string, A.WorkCalendar>();
        let workdays = 0;
        for (const raw of eachDate(start.value, end.value)) {
          const date = P.CalendarDate.of(raw),
            term = employment?.termsOn(date),
            assignment = assignmentHistory?.termsOn(date);
          if (!term || !assignment) throw new P.ConflictError("attendance_not_effective");
          let system = systemCache.get(assignment.workSystemId.value);
          if (!system) {
            system = (await tx.workSystems.findById(t, assignment.workSystemId)) ?? undefined;
            if (!system) throw new P.ConflictError("work_system_not_configured");
            systemCache.set(system.id.value, system);
          }
          const definition = system.definitionOn(date);
          if (!definition || !["fixed", "flex"].includes(definition.kind.value))
            throw new P.ConflictError("partial_absence_schedule_requires_review");
          let workCalendar = calendarCache.get(term.workplaceId.value);
          if (!workCalendar) {
            const rule = await tx.workRules.findByWorkplace(t, term.workplaceId),
              calendar = await tx.holidayCalendars.findByWorkplace(t, term.workplaceId);
            if (!rule || !calendar) throw new P.ConflictError("calendar_not_configured");
            workCalendar = new A.WorkCalendar(
              rule,
              calendar,
              await tx.calendarOverrides.listByWorkplace(t, term.workplaceId, start, end),
              deps.holidays,
            );
            calendarCache.set(term.workplaceId.value, workCalendar);
          }
          const day = workCalendar.dayOn(date);
          if (!day) throw new P.ConflictError("calendar_not_configured");
          const fixedSchedule = definition.kind.value === "fixed" ? definition.scheduleOn(date.weekday) : null;
          if (day.scheduledHoliday || (definition.kind.value === "fixed" && !fixedSchedule)) continue;
          const periodProfile =
            periodProfiles.find(
              (p) =>
                p.workplaceId.equals(term.workplaceId) &&
                p.conditions &&
                p.conditions.start <= raw &&
                p.conditions.end >= raw,
            )?.conditions ?? null;
          const segment = A.flexSegmentOn(periodProfile, raw);
          if (segment?.suspended) throw new P.ConflictError("overlapping_absence");
          const capacity =
            definition.kind.value === "flex"
              ? (segment?.standardDaySeconds ?? definition.flex?.standardDaySeconds?.seconds)
              : fixedSchedule?.workSeconds;
          if (!capacity) throw new P.ConflictError("partial_absence_schedule_requires_review");
          if (definition.kind.value === "flex" && input.contractTreatment == null && !periodProfile)
            throw new P.ConflictError("flex_conditions_review_required");
          workdays++;
          const schedule = { workSeconds: capacity };
          const already = existing
            .filter((a) => a.isActive && a.unit === "hours" && a.covers(date))
            .reduce((sum, a) => sum + a.secondsPerDay!, 0);
          if (seconds + already > schedule.workSeconds) throw new P.ConflictError("overlapping_absence");
          const leave = usages
            .filter((u) => u.isActive && u.date.equals(date))
            .reduce(
              (sum, u) =>
                sum +
                (u.unit.value === "hours"
                  ? u.hours!.value * 3600
                  : schedule.workSeconds * (u.unit.value === "half" ? 0.5 : 1)),
              0,
            );
          if (seconds + already + leave > schedule.workSeconds) throw new P.ConflictError("absence_leave_overlap");
        }
        if (workdays === 0) throw new P.ValidationError("absence_requires_scheduled_workday");
      }
      const r = A.AbsenceRecord.record({
        id: A.AbsenceRecordId.of(deps.ids.next()),
        tenantId: t,
        employeeId: e.id,
        start,
        end,
        unit: input.unit,
        secondsPerDay: input.secondsPerDay,
        policy: {
          ...policy,
          contractTreatment: input.contractTreatment ?? null,
          reference: ref.value + " / " + policy.reference,
          effectiveFrom: start,
          effectiveTo: policy.effectiveTo ? P.CalendarDate.of(policy.effectiveTo) : null,
        },
        reviewedBy: actor.userId,
        reviewedAt: now(),
      });
      await guardDates(
        tx,
        actor,
        e,
        eachDate(start.value, end.value).map((d) => P.CalendarDate.of(d)),
      );
      tx.absences.add(r);
      recordChanges(tx, actor, r);
      tx.revision.expect(t, revision);
      await tx.commit();
      return absenceDto(r);
    },
    async cancelAbsence(actor: Actor, input: { employeeId: string; id: string; reason: string }) {
      actor.membership.authorize("leave.manage");
      A.Reason.of(input.reason);
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t),
        e = await employee(tx, actor, input.employeeId);
      const r = (await tx.absences.listByEmployee(t, e.id)).find((a) => a.id.value === input.id);
      if (!r) throw new P.NotFoundError("absence_not_found");
      const protection = await tx.workProtections.latest(t, e.id);
      if (protection?.maternityAbsenceId?.value === r.id.value) throw new P.ConflictError("managed_maternity_absence");
      await guardDates(
        tx,
        actor,
        e,
        eachDate(r.start.value, r.end.value).map((d) => P.CalendarDate.of(d)),
      );
      r.cancel(now());
      tx.absences.saveCancellation(r);
      recordChanges(tx, actor, r);
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of("absence.cancel_reason"),
            subject: P.AuditSubject.ref("employee", e.id),
            occurredAt: now(),
            data: P.AuditData.of({ absenceId: r.id.value, reason: input.reason }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(t, revision);
      await tx.commit();
      return absenceDto(r);
    },
    async agreements(actor: Actor, workplaceId: string) {
      actor.membership.authorize("agreement.manage");
      return (
        await deps.uow
          .begin()
          .overtimeAgreements.listByWorkplace(actor.membership.tenantId, P.WorkplaceId.of(workplaceId))
      ).map(agreementDto);
    },
    async saveAgreement(
      actor: Actor,
      input: {
        workplaceId: string;
        periodStart: string;
        generalMonthly: number;
        generalAnnual: number;
        special: { monthlyWithHoliday: number; annual: number; maxMonthsOverGeneral: number } | null;
        filedOn: string;
      },
    ) {
      actor.membership.authorize("agreement.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const w = await tx.workplaces.findById(t, P.WorkplaceId.of(input.workplaceId));
      if (!w) throw new P.NotFoundError("workplace_not_found");
      const a = A.OvertimeAgreement.draft({
        id: A.Agreement36Id.of(deps.ids.next()),
        tenantId: t,
        workplaceId: w.id,
        periodStart: P.CalendarDate.of(input.periodStart),
        limits: A.OvertimeLimits.of({
          generalMonthly: A.WorkDuration.ofSeconds(input.generalMonthly),
          generalAnnual: A.WorkDuration.ofSeconds(input.generalAnnual),
          special: input.special
            ? {
                monthlyWithHoliday: A.WorkDuration.ofSeconds(input.special.monthlyWithHoliday),
                annual: A.WorkDuration.ofSeconds(input.special.annual),
                maxMonthsOverGeneral: input.special.maxMonthsOverGeneral,
              }
            : null,
          yearlyVariable: false,
        }),
        now: now(),
      });
      const previous = await tx.overtimeAgreements.listByWorkplace(t, w.id);
      if (previous.some((p) => p.periodStart.isBefore(a.periodEnd) && a.periodStart.isBefore(p.periodEnd)))
        throw new P.ConflictError("agreement_period_overlap");
      const bad = evaluateAgreement36({
        agreement: a.toEngine(),
        months: [],
        rules: rules().overtime(await profile(tx, actor, w)),
      }).filter((f) => f.code === "agreement_general_exceeds_law" || f.code === "agreement_special_exceeds_law");
      if (bad.length) throw new P.ValidationError("agreement_exceeds_law");
      const filedOn = P.CalendarDate.of(input.filedOn);
      if (filedOn.value > deps.time.dateAt(now().value, w.timeZone.value))
        throw new P.ValidationError("agreement_filing_in_future");
      a.file(filedOn, now());
      tx.overtimeAgreements.add(a);
      recordChanges(tx, actor, a);
      tx.revision.expect(t, revision);
      await tx.commit();
      return agreementDto(a);
    },
    async close(
      actor: Actor,
      input: {
        workplaceId: string;
        month: string;
        laborHistoryReference?: string | undefined;
        agreementDetailReference?: string | undefined;
        reviewedViolationReason?: string | undefined;
        specialClauseActivations?: SpecialClauseActivation[] | undefined;
      },
    ) {
      actor.membership.authorize("attendance.close");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t);
      const w = await tx.workplaces.findById(t, P.WorkplaceId.of(input.workplaceId));
      if (!w) throw new P.NotFoundError("workplace_not_found");
      const month = A.PayrollMonth.of(input.month),
        wr = await tx.workRules.findByWorkplace(t, w.id),
        terms = wr?.termsOn(P.CalendarDate.of(input.month + "-01"));
      if (!terms) throw new P.ConflictError("work_rule_not_effective");
      A.requireOperationalWorkplace(w);
      A.requireOperationalRule(terms);
      const range = month.period(terms.closingDay);
      const today = deps.time.dateAt(now().value, w.timeZone.value);
      if (range.end.value >= today) throw new P.ConflictError("period_not_finished");
      const scopeConfirmation = deps.supportedScope ? await deps.supportedScope.require(actor, w.id.value) : null;
      let period = await tx.closingPeriods.find(t, w.id, month);
      const isNew = period === null;
      if (!period) {
        period = A.ClosingPeriod.open({
          id: A.ClosingPeriodId.of(deps.ids.next()),
          tenantId: t,
          workplaceId: w.id,
          month,
        });
      }
      period.ensureOpen();
      const people: P.Employee[] = [];
      for (const e of await tx.employees.listByTenant(t)) {
        if (e.hireDate.isAfter(range.end) || (e.retireDate && e.retireDate.isBefore(range.start))) continue;
        const employment = await tx.employmentHistories.findByEmployee(t, e.id);
        const start = e.hireDate.isAfter(range.start) ? e.hireDate : range.start,
          end = e.retireDate?.isBefore(range.end) ? e.retireDate : range.end;
        const workplaces = eachDate(start.value, end.value).map(
          (date) => employment?.termsOn(P.CalendarDate.of(date))?.workplaceId.value ?? null,
        );
        if (workplaces.includes(w.id.value)) {
          people.push(e);
        }
      }
      if (!people.length) throw new P.ConflictError("closing_has_no_employees");
      const activations = input.specialClauseActivations ?? [];
      if (
        new Set(activations.map((a) => a.employeeId)).size !== activations.length ||
        activations.some((a) => a.periodStart !== range.start.value || !people.some((e) => e.id.value === a.employeeId))
      )
        throw new P.ValidationError("invalid_special_clause_association");
      const snapshots = [];
      period.close({ by: actor.userId, now: now() });
      for (const e of people) {
        const inPeriod = (date: string) => date >= range.start.value && date <= range.end.value;
        for (const request of await tx.requests.listByEmployee(t, e.id)) {
          if (request.status.value !== "pending") continue;
          let affectsPeriod = inPeriod(request.payload.date.value);
          for (const correction of request.payload.corrections) {
            if (correction.at && inPeriod(deps.time.dateAt(correction.at.value, w.timeZone.value)))
              affectsPeriod = true;
            const target = correction.target ? await tx.punches.findById(t, e.id, correction.target) : null;
            if (target && inPeriod(deps.time.dateAt(target.occurredAt.value, w.timeZone.value))) affectsPeriod = true;
          }
          if (affectsPeriod) throw new P.ConflictError("pending_requests_in_period");
        }
        const report = await reports(actor, { ...input, employeeId: e.id.value });
        if (
          !(
            deps.capabilities?.closingWorkSystems ??
            deps.capabilities?.workSystems ??
            A.INITIAL_ATTENDANCE_CAPABILITIES.closingWorkSystems!
          ).includes(report.workSystem)
        )
          throw new P.ValidationError("work_system_operational_support_pending");
        const currentAssignment = (await tx.attendanceAssignments.findByEmployee(t, e.id))?.termsOn(
          e.hireDate.isAfter(range.start) ? e.hireDate : range.start,
        );
        if (currentAssignment?.leaveGrantMethod.kind !== "hire_date")
          throw new P.ConflictError("advanced_leave_grant_support_pending");
        const reviewed = input.reviewedViolationReason ? A.Reason.of(input.reviewedViolationReason).value : null;
        const knownIssues: string[] = report.warnings.map((warning) => warning.code);
        if (
          report.warnings.length &&
          (!reviewed || report.warnings.some((warning) => warning.code !== "insufficient_break"))
        )
          throw new P.ConflictError("attendance_requires_review");
        if (reviewed && actor.membership.employeeId?.equals(e.id)) throw new P.ForbiddenError("self_exception_review");
        const p = await profile(tx, actor, w);
        const { offset, agreementDetailReference, conditionRecord, specialClauseAssessment, issues } =
          await reviewOvertime(tx, actor, {
            employee: e,
            workplace: w,
            workRule: wr,
            month,
            closingDay: terms.closingDay,
            range,
            report,
            profile: p,
            reviewed,
            activation: activations.find((a) => a.employeeId === e.id.value),
            input,
          });
        knownIssues.push(...issues);
        const punches = await tx.punches.listByEmployee(
          t,
          e.id,
          P.Timestamp.of(Math.max(0, startOfLocalDay(range.start.plusDays(-7).value, offset))),
          P.Timestamp.of(startOfLocalDay(range.end.plusDays(2).value, offset)),
        );
        const assignment = await tx.attendanceAssignments.findByEmployee(t, e.id);
        const employment = await tx.employmentHistories.findByEmployee(t, e.id);
        const calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
        const definitions = [];
        for (const entry of assignment?.history.entries ?? []) {
          const system = await tx.workSystems.findById(t, entry.value.workSystemId);
          if (system) definitions.push({ id: system.id.value, entries: system.history.entries });
        }
        const flexConditionVersions = await tx.flexPeriodConditions.listLatest(t, e.id);
        const workProtection = await tx.workProtections.latest(t, e.id);
        const protectionEvidence = workProtection
          ? {
              version: workProtection.version,
              recordedAt: workProtection.recordedAt.value,
              conditionsHash: (await hash(JSON.stringify(workProtection.conditions))).value,
            }
          : null;
        const inputData = JSON.stringify({
          schemaVersion: 1,
          payrollFormatVersion: "kumibase.seconds.v3",
          scopeConfirmation,
          closingReview: { note: reviewed, issues: knownIssues },
          specialClauseAssessment,
          revision,
          laborHistoryReference: input.laborHistoryReference ?? null,
          agreementDetailReference,
          agreementConditions: conditionRecord?.toJSON() ?? null,
          profile: p,
          employee: { id: e.id.value, code: e.code.value, name: e.name.value },
          workplace: { id: w.id.value, timeZone: w.timeZone.value },
          rule: wr?.history.entries,
          calendar: calendar?.history.entries,
          employment: employment?.history.entries,
          activeWorkplacePeriods: employment
            ? workplaceEmploymentPeriods(e, employment, w.id)
                .filter((span) => span.start <= range.end.value && span.end >= range.start.value)
                .map((span) => ({
                  start: span.start < range.start.value ? range.start.value : span.start,
                  end: span.end > range.end.value ? range.end.value : span.end,
                }))
            : [],
          assignment: assignment?.history.entries,
          definitions,
          flexConditionVersions,
          workProtection: protectionEvidence,
          punches: punches.map((v) => ({
            id: v.id.value,
            at: v.occurredAt.value,
            kind: v.kind.value,
            supersedes: v.supersedesId?.value,
            voided: v.voided,
          })),
          absences: (await tx.absences.listByEmployee(t, e.id)).map(absenceDto),
          leaveGrants: (await tx.leaveGrants.listByEmployee(t, e.id)).map(grantDto),
          leaveUsages: (await tx.leaveUsages.listByEmployee(t, e.id)).map(usageDto),
          overrides: await tx.calendarOverrides.listByWorkplace(
            t,
            w.id,
            range.start.plusDays(-7),
            range.end.plusDays(1),
          ),
          shifts: await tx.shifts.listCurrent(t, e.id, range.start.plusDays(-7), range.end.plusDays(1)),
          requests: (await tx.requests.listByEmployee(t, e.id)).map(requestDto),
        });
        const manifest = A.CalculationManifest.of({
          ruleVersion: "jp-2026-12-07-attendance.1",
          inputHash: await hash(inputData),
          capturedAt: now(),
          inputVersions: [`tenant-revision:${revision}`, `employee:${e.id.value}:${e.version.value}`],
          inputData,
        });
        snapshots.push(
          A.ClosingSnapshot.take({
            period,
            employeeId: e.id,
            totals: A.AttendanceTotals.of(report.totals),
            engineVersion: A.EngineVersion.of("kumibase-0.0.1+att.20261207"),
            flex: report.flex ? A.FlexClosingSummary.of(report.flex) : null,
            manifest,
            report,
          }),
        );
      }
      if (isNew) tx.closingPeriods.add(period);
      else tx.closingPeriods.update(period);
      tx.closingPeriods.addSnapshots(t, snapshots);
      recordChanges(tx, actor, period);
      tx.revision.expect(t, revision);
      await tx.commit();
      return {
        workplaceId: w.id.value,
        month: month.value,
        isClosed: true,
        closingSeq: period.closedSeq,
        employees: snapshots.length,
      };
    },
    async reopen(actor: Actor, input: { workplaceId: string; month: string; reason: string; expectedVersion: number }) {
      actor.membership.authorize("attendance.close");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      const period = await tx.closingPeriods.find(
        t,
        P.WorkplaceId.of(input.workplaceId),
        A.PayrollMonth.of(input.month),
      );
      if (!period) throw new P.NotFoundError("closing_not_found");
      if (period.version.value !== input.expectedVersion) throw new P.ConflictError("stale_version");
      period.reopen({ by: actor.userId, reason: A.Reason.of(input.reason), now: now() });
      tx.closingPeriods.update(period);
      recordChanges(tx, actor, period);
      await tx.commit();
      return { workplaceId: input.workplaceId, month: input.month, isClosed: false, version: period.version.value + 1 };
    },
    async closing(actor: Actor, input: { workplaceId: string; month: string }) {
      actor.membership.authorize("attendance.close");
      const p = await deps.uow
        .begin()
        .closingPeriods.find(
          actor.membership.tenantId,
          P.WorkplaceId.of(input.workplaceId),
          A.PayrollMonth.of(input.month),
        );
      return {
        workplaceId: input.workplaceId,
        month: input.month,
        isClosed: p?.isClosed ?? false,
        version: p?.version.value ?? null,
        closingSeq: p?.closedSeq ?? null,
        events:
          p?.events.map((e) => ({
            seq: e.seq,
            kind: e.kind.value,
            by: e.by.value,
            reason: e.reason?.value ?? null,
            at: e.at.value,
          })) ?? [],
      };
    },
    async payroll(actor: Actor, input: { workplaceId: string; month: string; closingSeq?: number | undefined }) {
      actor.membership.authorize("attendance.export");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      const p = await tx.closingPeriods.find(t, P.WorkplaceId.of(input.workplaceId), A.PayrollMonth.of(input.month));
      const seq = input.closingSeq ?? p?.closedSeq;
      if (!p || !seq || !p.events.some((e) => e.seq === seq && e.kind.value === "close"))
        throw new P.ConflictError("period_not_closed");
      const snapshots = await tx.closingPeriods.listSnapshots(t, p.id, seq);
      if (!snapshots.length || snapshots.some((s) => !s.manifest || !s.report))
        throw new P.ConflictError("closing_manifest_required");
      const rows: CsvCell[][] = [];
      let format: string | null = null;
      for (const s of snapshots) {
        await s.manifest!.verifyInput();
        const raw: unknown = JSON.parse(s.manifest!.data.inputData ?? "{}");
        if (
          raw === null ||
          typeof raw !== "object" ||
          !("employee" in raw) ||
          raw.employee === null ||
          typeof raw.employee !== "object" ||
          !("code" in raw.employee) ||
          typeof raw.employee.code !== "string" ||
          !("name" in raw.employee) ||
          typeof raw.employee.name !== "string"
        )
          throw new P.ConflictError("closing_manifest_required");
        const rowFormat = "payrollFormatVersion" in raw ? raw.payrollFormatVersion : "kumibase.seconds.v1";
        if (
          rowFormat !== "kumibase.seconds.v1" &&
          rowFormat !== "kumibase.seconds.v2" &&
          rowFormat !== "kumibase.seconds.v3"
        )
          throw new P.ConflictError("unsupported_payroll_format");
        if (format !== null && format !== rowFormat) throw new P.ConflictError("mixed_payroll_format");
        if (format === null) {
          format = rowFormat;
          rows.push([
            "出力版",
            "締め連番",
            "社員番号",
            "氏名",
            ...A.PAYROLL_TIME_COLUMNS,
            "確認事項",
            ...(format !== "kumibase.seconds.v1" ? ["年休以外の休業(JSON・給与側で勤務暦照合)"] : []),
            ...(format === "kumibase.seconds.v3"
              ? [
                  "flexSettlementClosed",
                  "flexShortageSeconds",
                  "flexWithinStatutoryExcessSeconds",
                  "deferredOvertimeSeconds",
                ]
              : []),
          ]);
        }
        rows.push([
          rowFormat,
          seq,
          raw.employee.code,
          raw.employee.name,
          ...A.PAYROLL_TIME_COLUMNS.map((k) => s.totals.get(k).seconds),
          "closingReview" in raw &&
          raw.closingReview &&
          typeof raw.closingReview === "object" &&
          "issues" in raw.closingReview &&
          Array.isArray(raw.closingReview.issues)
            ? raw.closingReview.issues.filter((v: unknown) => typeof v === "string").join(" / ")
            : s.report!.warnings.map((v) => v.code).join(" / "),
          ...(rowFormat !== "kumibase.seconds.v1" ? [JSON.stringify(payrollAbsenceFacts(raw, s.report!.period))] : []),
          ...(rowFormat === "kumibase.seconds.v3"
            ? [
                s.flex?.settlementClosed ?? "",
                s.flex?.shortage.seconds ?? 0,
                s.flex?.withinStatutoryExcess.seconds ?? 0,
                s.totals.get("deferredOvertimeSeconds").seconds,
              ]
            : []),
        ]);
      }
      const content = csv(rows),
        digest = (await hash(content)).value;
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of("payroll.export"),
            subject: P.AuditSubject.ref("closing_period", p.id),
            occurredAt: now(),
            data: P.AuditData.of({ closingSeq: seq, format, hash: digest }),
          },
          actor.auditContext,
        ),
      );
      await tx.commit();
      return {
        fileName: `payroll-${input.month}-v${seq}.csv`,
        closingSeq: seq,
        hash: digest,
        content,
        unit: "seconds" as const,
      };
    },
    async attendanceBook(actor: Actor, input: ReportInput) {
      actor.membership.authorize("attendance.export");
      const r = await reports(actor, input);
      return {
        fileName: `attendance-${input.employeeId}-${input.month}.csv`,
        isClosed: r.isClosed,
        content: csv([
          ["日付", "実労働秒", "所定内秒", "法定内残業秒", "時間外秒", "深夜秒", "法定休日秒", "警告"],
          ...r.days.map((d) => [
            d.date,
            d.workedSeconds,
            d.withinScheduledSeconds,
            d.extraWithinStatutorySeconds,
            d.overtimeSeconds,
            d.lateNightSeconds,
            d.legalHolidaySeconds,
            r.warnings
              .filter((w) => w.date === d.date)
              .map((w) => w.code)
              .join(" / "),
          ]),
        ]),
      };
    },
    async annualLeaveBook(actor: Actor, input: { employeeId: string; asOf: string }) {
      actor.membership.authorize("attendance.export");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, input.employeeId),
        on = P.CalendarDate.of(input.asOf);
      const c = await leaveContext(tx, actor, e, on);
      return {
        fileName: `annual-leave-${e.code.value}-${input.asOf}.csv`,
        content: csv([
          ["社員番号", "氏名", "基準日", "付与日数", "失効日", "取得日", "取得単位", "時間数", "由来", "取消日時"],
          ...c.grants.map((g) => [
            e.code.value,
            e.name.value,
            g.date.value,
            g.days.value,
            g.expiresOn.value,
            "",
            "",
            "",
            "",
            "",
          ]),
          ...c.usages
            .filter((u) => !u.date.isAfter(on))
            .map((u) => [
              e.code.value,
              e.name.value,
              "",
              "",
              "",
              u.date.value,
              u.unit.value,
              u.hours?.value ?? "",
              u.origin.value,
              u.cancelledAt?.value ?? "",
            ]),
        ]),
      };
    },
    async workerRegister(actor: Actor, input: { employeeId: string; asOf: string }) {
      actor.membership.authorize("personnel.view");
      actor.membership.authorize("attendance.export");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, input.employeeId),
        t = actor.membership.tenantId;
      const personnel = await tx.personnelRecords.findByEmployee(t, e.id),
        employment = await tx.employmentHistories.findByEmployee(t, e.id);
      if (!personnel || !employment) throw new P.ConflictError("worker_register_incomplete");
      const entry = P.WorkerRegisterEntry.capture(e, personnel, employment, P.CalendarDate.of(input.asOf));
      entry.requireComplete();
      return {
        fileName: `worker-register-${e.code.value}-${input.asOf}.csv`,
        content: csv([
          [
            "社員番号",
            "氏名",
            "生年月日",
            "性別",
            "住所",
            "入社日",
            "退職日",
            "退職事由",
            "適用日",
            "事業場",
            "職務",
            "履歴",
            "従事する業務の種類",
            "死亡年月日",
            "死亡の原因",
          ],
          ...entry.history.map((h) => [
            e.code.value,
            e.name.value,
            entry.birthDate?.value,
            entry.gender?.value,
            entry.address?.value,
            entry.hireDate.value,
            entry.retireDate?.value,
            entry.retireReason?.value,
            h.effectiveFrom.value,
            h.value.workplaceId.value,
            h.value.jobTitle?.value,
            personnel.statutoryDetails?.value.careerHistory,
            personnel.statutoryDetails?.value.workDescription,
            personnel.statutoryDetails?.value.deathDate,
            personnel.statutoryDetails?.value.deathCause,
          ]),
        ]),
      };
    },
  };
}
