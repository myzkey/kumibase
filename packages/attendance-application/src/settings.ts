import * as A from "@kumibase/attendance-domain";
import {
  type Actor,
  type Clock,
  type IdGenerator,
  recordChanges,
  requireOtherEmployee,
  requireVersion,
} from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import { guardOpenPeriod } from "./closing-guard.ts";
import { requireHourlyLeaveConversion } from "./hourly-leave-conversion.ts";
import type { AttendanceUnitOfWork, AttendanceUnitOfWorkFactory, CivilTime } from "./ports.ts";
export type DefinitionInput = {
  kind: string;
  schedule: { start: number; end: number; breakSeconds: number } | null;
  flex: {
    settlementMonths: number;
    frameBasis: string;
    contractSeconds: number | null;
    standardDaySeconds?: number | null | undefined;
    operationReview?: A.FlexOperationReview | null | undefined;
  } | null;
  fixedWeekdays?:
    | readonly { day: number; schedule: { start: number; end: number; breakSeconds: number } | null }[]
    | null;
};
export function definition(input: DefinitionInput): A.WorkSystemDefinition {
  return A.WorkSystemDefinition.reconstitute({
    kind: A.WorkSystemKind.of(input.kind),
    schedule: input.schedule === null ? null : A.DaySchedule.of(input.schedule),
    fixedWeekdays:
      input.fixedWeekdays?.map((d) => ({
        day: d.day,
        schedule: d.schedule === null ? null : A.DaySchedule.of(d.schedule),
      })) ?? null,
    flex:
      input.flex === null
        ? null
        : {
            ...(input.flex.operationReview == null
              ? {}
              : { operationReview: A.flexOperationReview(input.flex.operationReview) }),
            settlementMonths: A.SettlementMonths.of(input.flex.settlementMonths),
            frameBasis: A.FlexFrameBasis.of(input.flex.frameBasis),
            contractSeconds:
              input.flex.contractSeconds === null ? null : A.WorkDuration.ofSeconds(input.flex.contractSeconds),
            ...(input.flex.standardDaySeconds == null
              ? {}
              : { standardDaySeconds: A.WorkDuration.ofSeconds(input.flex.standardDaySeconds) }),
          },
  });
}
const ruleDto = (r: A.WorkRule) => ({
  workplaceId: r.workplaceId.value,
  version: r.version.value,
  entries: r.history.entries.map((e) => ({
    effectiveFrom: e.effectiveFrom.value,
    weekStart: e.value.weekStart.value,
    closingDay: e.value.closingDay.value,
    autoDeductBreak: e.value.autoDeductBreak,
    legalHoliday: { kind: e.value.legalHoliday.kind, day: e.value.legalHoliday.day?.value ?? null },
  })),
});
const calendarDto = (r: A.HolidayCalendar) => ({
  workplaceId: r.workplaceId.value,
  version: r.version.value,
  entries: r.history.entries.map((e) => ({
    effectiveFrom: e.effectiveFrom.value,
    weekdays: [...e.value.holidayWeekdays.values],
    includeNationalHolidays: e.value.includeNationalHolidays,
  })),
});
const systemDto = (s: A.WorkSystem) => ({
  id: s.id.value,
  name: s.name.value,
  version: s.version.value,
  entries: s.history.entries.map((e) => ({
    effectiveFrom: e.effectiveFrom.value,
    kind: e.value.kind.value,
    schedule: e.value.schedule?.engine ?? null,
    flex: e.value.flex
      ? {
          settlementMonths: e.value.flex.settlementMonths.value,
          frameBasis: e.value.flex.frameBasis.value,
          contractSeconds: e.value.flex.contractSeconds?.seconds ?? null,
          standardDaySeconds: e.value.flex.standardDaySeconds?.seconds ?? null,
          operationReview: e.value.flex.operationReview ?? null,
        }
      : null,
    fixedWeekdays: e.value.fixedWeekdays?.map((d) => ({ day: d.day, schedule: d.schedule?.engine ?? null })) ?? null,
  })),
});
const assignmentDto = (a: A.AttendanceAssignment) => ({
  employeeId: a.employeeId.value,
  version: a.version.value,
  entries: a.history.entries.map((e) => ({
    effectiveFrom: e.effectiveFrom.value,
    workSystemId: e.value.workSystemId.value,
    leaveGrantClass: e.value.leaveGrantClass.value,
    leaveGrantMethod: e.value.leaveGrantMethod.toJSON(),
    weeklyWorkdays: e.value.weeklyWorkdays?.value ?? null,
    annualWorkdays: e.value.annualWorkdays,
    weeklyContractSeconds: e.value.weeklyContractSeconds,
    hourlyLeaveAgreement: e.value.hourlyLeaveAgreement?.value ?? null,
  })),
});
export type AttendanceSettingsDeps = {
  uow: AttendanceUnitOfWorkFactory;
  clock: Clock;
  ids: IdGenerator;
  time: CivilTime;
  capabilities?: A.AttendanceCapabilities;
};
export function createAttendanceSettings(deps: AttendanceSettingsDeps) {
  const checkOperational = (reviewedDefinition: A.WorkSystemDefinition, capabilities = deps.capabilities) => {
    A.requireOperationalSystem(reviewedDefinition, capabilities);
    const filed = reviewedDefinition.flex?.operationReview?.agreementFiledOn;
    if (filed && filed > deps.time.dateAt(deps.clock.now(), "Asia/Tokyo"))
      throw new P.ValidationError("flex_agreement_filing_in_future");
  };
  const now = () => P.Timestamp.of(deps.clock.now());
  const workplace = async (actor: Actor, id: string) => {
    const w = await deps.uow.begin().workplaces.findById(actor.membership.tenantId, P.WorkplaceId.of(id));
    if (!w) throw new P.NotFoundError("workplace_not_found");
    return w;
  };
  const future = (date: P.CalendarDate, zone: P.TimeZone) => {
    if (!date.isAfter(P.CalendarDate.of(deps.time.dateAt(deps.clock.now(), zone.value))))
      throw new P.ValidationError("revision_must_be_future");
  };
  const todayAt = (zone: P.TimeZone) => P.CalendarDate.of(deps.time.dateAt(deps.clock.now(), zone.value));
  const correctionMeta = (actor: Actor, reason: string) => ({
    by: actor.userId,
    reason: A.Reason.of(reason).value,
    at: now(),
  });
  const guardSystem = async (tx: AttendanceUnitOfWork, actor: Actor, target: P.CalendarDate) => {
    // A system can be shared across workplaces. Use all configured time zones and period boundaries conservatively.
    const workplaces = await tx.workplaces.listByTenant(actor.membership.tenantId);
    if (!workplaces.length) throw new P.ConflictError("workplace_not_configured");
    for (const w of workplaces) {
      future(target, w.timeZone);
      const rule = await tx.workRules.findByWorkplace(actor.membership.tenantId, w.id);
      if (!rule) continue;
      const terms = rule.termsOn(target);
      if (!terms) continue;
      if (!A.PayrollMonth.containing(target, terms.closingDay).period(terms.closingDay).start.equals(target))
        throw new P.ValidationError("work_system_not_period_start");
      await guardOpenPeriod(tx, actor.membership.tenantId, w.id, target, deps.ids);
    }
    return workplaces.reduce((latest, w) => {
      const local = todayAt(w.timeZone);
      return local.isAfter(latest) ? local : latest;
    }, todayAt(workplaces[0]!.timeZone));
  };
  const guardSystemContract = async (
    tx: AttendanceUnitOfWork,
    actor: Actor,
    system: A.WorkSystem,
    target: P.CalendarDate,
    replacement: A.WorkSystemDefinition | null,
  ) => {
    const previous = system.definitionOn(target),
      next = replacement ?? system.definitionOn(target.plusDays(-1));
    const shape = (value: A.WorkSystemDefinition | null) =>
      value &&
      JSON.stringify({
        kind: value.kind.value,
        seconds: value.schedule?.workSeconds,
        weekdays: value.fixedWeekdays
          ?.map((day) => ({ day: day.day, seconds: day.schedule?.workSeconds ?? null }))
          .toSorted((a, b) => a.day - b.day),
        flex: value.flex && {
          settlementMonths: value.flex.settlementMonths.value,
          standardDaySeconds: value.flex.standardDaySeconds?.seconds,
          operationReview: value.flex.operationReview,
          contractSeconds: value.flex.contractSeconds?.seconds,
        },
      });
    if (shape(previous) === shape(next)) return;
    for (const employee of await tx.employees.listByTenant(actor.membership.tenantId)) {
      const assignment = await tx.attendanceAssignments.findByEmployee(actor.membership.tenantId, employee.id);
      if (assignment?.history.entries.some((entry) => entry.value.workSystemId.equals(system.id)))
        throw new P.ConflictError(
          "work_system_contract_change_requires_new_assignment",
          "所定時間・曜日が変わる制度は新しく作り、勤怠割り当てで将来の切替日と資格を確認してください",
        );
    }
  };
  return {
    async listSystems(actor: Actor) {
      actor.membership.authorize("attendance.manage");
      return (await deps.uow.begin().workSystems.listByTenant(actor.membership.tenantId)).map(systemDto);
    },
    async createSystem(actor: Actor, input: { name: string; effectiveFrom: string; definition: DefinitionInput }) {
      actor.membership.authorize("attendance.manage");
      const parsedDefinition = definition(input.definition);
      checkOperational(parsedDefinition, deps.capabilities);
      const w = A.WorkSystem.create({
          id: A.WorkSystemId.of(deps.ids.next()),
          tenantId: actor.membership.tenantId,
          name: A.WorkSystemName.of(input.name),
          effectiveFrom: P.CalendarDate.of(input.effectiveFrom),
          definition: parsedDefinition,
          now: now(),
        }),
        tx = deps.uow.begin();
      tx.workSystems.add(w);
      recordChanges(tx, actor, w);
      await tx.commit();
      return systemDto(w);
    },
    async setSystem(
      actor: Actor,
      id: string,
      input: {
        name: string;
        effectiveFrom: string;
        definition: DefinitionInput;
        expectedVersion: number;
        correctionReason?: string | undefined;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      tx.revision.expect(t, await tx.revision.read(t));
      const system = await tx.workSystems.findById(t, A.WorkSystemId.of(id));
      if (!system) throw new P.NotFoundError("work_system_not_found");
      requireVersion(system.version.value, input.expectedVersion);
      const date = P.CalendarDate.of(input.effectiveFrom),
        value = definition(input.definition);
      checkOperational(value, deps.capabilities);
      const today = await guardSystem(tx, actor, date);
      await guardSystemContract(tx, actor, system, date, value);
      if (system.history.entries.some((entry) => entry.value.kind.value !== value.kind.value))
        throw new P.ValidationError("work_system_kind_change_not_supported");
      const meta = input.correctionReason === undefined ? null : correctionMeta(actor, input.correctionReason);
      system.rename(A.WorkSystemName.of(input.name), now());
      if (meta) {
        system.replaceFuture(date, value, today, meta.at);
        tx.workSystems.correctFuture(system, date, meta);
      } else {
        system.revise(date, value, now());
        tx.workSystems.update(system);
      }
      recordChanges(tx, actor, system);
      await tx.commit();
      const saved = await deps.uow.begin().workSystems.findById(t, system.id);
      if (!saved) throw new P.NotFoundError("work_system_not_found");
      return systemDto(saved);
    },
    async getWorkplace(actor: Actor, id: string) {
      actor.membership.authorize("attendance.manage");
      const w = await workplace(actor, id),
        tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        r = await tx.workRules.findByWorkplace(t, w.id),
        c = await tx.holidayCalendars.findByWorkplace(t, w.id);
      return { workRule: r ? ruleDto(r) : null, holidayCalendar: c ? calendarDto(c) : null };
    },
    async setRule(
      actor: Actor,
      id: string,
      input: {
        effectiveFrom: string;
        weekStart: number;
        correctionReason?: string | undefined;
        closingDay: number;
        autoDeductBreak: boolean;
        legalHoliday: { kind: string; day: number | null };
        expectedVersion: number | null;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const readGeneration = await deps.uow.begin().revision.read(actor.membership.tenantId);
      const w = await workplace(actor, id),
        tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        old = await tx.workRules.findByWorkplace(t, w.id),
        effective = P.CalendarDate.of(input.effectiveFrom);
      A.requireOperationalWorkplace(w);
      tx.revision.expect(t, readGeneration);
      requireVersion(old?.version.value, input.expectedVersion);
      if (!old && input.correctionReason !== undefined) throw new P.NotFoundError("future_setting_version_not_found");
      if (old) future(effective, w.timeZone);
      const legal = input.legalHoliday;
      if (legal.kind !== "weekday" && legal.kind !== "calendar") throw new P.ValidationError("invalid_legal_holiday");
      if ((legal.kind === "weekday") !== (legal.day !== null)) throw new P.ValidationError("invalid_legal_holiday");
      const terms = {
        weekStart: A.DayOfWeek.of(input.weekStart),
        closingDay: A.ClosingDay.of(input.closingDay),
        autoDeductBreak: input.autoDeductBreak,
        legalHoliday:
          legal.kind === "weekday"
            ? A.LegalHolidayRule.weekday(A.DayOfWeek.of(legal.day!))
            : A.LegalHolidayRule.calendar(),
      };
      A.requireOperationalRule(terms);
      if (old) {
        const previous = old.history.latest.value;
        if (!previous.closingDay.equals(terms.closingDay) || !previous.weekStart.equals(terms.weekStart))
          throw new P.ValidationError("work_rule_boundary_change_not_supported");
        await guardOpenPeriod(tx, t, w.id, effective, deps.ids);
        if (input.correctionReason === undefined) {
          old.revise(effective, terms, now());
          tx.workRules.update(old);
        } else {
          const meta = correctionMeta(actor, input.correctionReason);
          old.replaceFuture(effective, terms, todayAt(w.timeZone), meta.at);
          tx.workRules.correctFuture(old, effective, meta);
        }
        recordChanges(tx, actor, old);
      } else {
        const r = A.WorkRule.start({ workplaceId: w.id, tenantId: t, effectiveFrom: effective, terms, now: now() });
        tx.workRules.add(r);
        recordChanges(tx, actor, r);
      }
      await tx.commit();
      return this.getWorkplace(actor, id);
    },
    async setCalendar(
      actor: Actor,
      id: string,
      input: {
        effectiveFrom: string;
        weekdays: number[];
        correctionReason?: string | undefined;
        includeNationalHolidays: boolean;
        expectedVersion: number | null;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const readGeneration = await deps.uow.begin().revision.read(actor.membership.tenantId);
      const w = await workplace(actor, id),
        tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        old = await tx.holidayCalendars.findByWorkplace(t, w.id),
        date = P.CalendarDate.of(input.effectiveFrom);
      tx.revision.expect(t, readGeneration);
      requireVersion(old?.version.value, input.expectedVersion);
      if (!old && input.correctionReason !== undefined) throw new P.NotFoundError("future_setting_version_not_found");
      if (old) future(date, w.timeZone);
      const pattern = A.HolidayPattern.of(A.DaysOfWeek.of(input.weekdays), input.includeNationalHolidays);
      if (old) {
        await guardOpenPeriod(tx, t, w.id, date, deps.ids);
        if (input.correctionReason === undefined) {
          old.revise(date, pattern, now());
          tx.holidayCalendars.update(old);
        } else {
          const meta = correctionMeta(actor, input.correctionReason);
          old.replaceFuture(date, pattern, todayAt(w.timeZone), meta.at);
          tx.holidayCalendars.correctFuture(old, date, meta);
        }
        recordChanges(tx, actor, old);
      } else {
        const c = A.HolidayCalendar.start({ workplaceId: w.id, tenantId: t, effectiveFrom: date, pattern, now: now() });
        tx.holidayCalendars.add(c);
        recordChanges(tx, actor, c);
      }
      await tx.commit();
      return this.getWorkplace(actor, id);
    },
    async getAssignment(actor: Actor, id: string) {
      const eid = P.EmployeeId.of(id);
      actor.membership.authorize("attendance.view", { employeeId: eid });
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      if (!(await tx.employees.findById(t, eid))) throw new P.NotFoundError("employee_not_found");
      const a = await tx.attendanceAssignments.findByEmployee(t, eid);
      return a ? assignmentDto(a) : null;
    },
    async setAssignment(
      actor: Actor,
      id: string,
      input: {
        effectiveFrom: string;
        workSystemId: string;
        correctionReason?: string | undefined;
        leaveGrantClass: string;
        leaveGrantMethod: string;
        weeklyWorkdays: number | null;
        annualWorkdays?: number | null;
        weeklyContractSeconds?: number | null;
        hourlyLeaveAgreement?: A.HourlyLeaveAgreementInput | null | undefined;
        expectedVersion: number | null;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const readGeneration = await deps.uow.begin().revision.read(actor.membership.tenantId);
      const eid = P.EmployeeId.of(id);
      requireOtherEmployee(actor, eid);
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        e = await tx.employees.findById(t, eid),
        system = await tx.workSystems.findById(t, A.WorkSystemId.of(input.workSystemId));
      if (!e) throw new P.NotFoundError("employee_not_found");
      if (!system) throw new P.NotFoundError("work_system_not_found");
      const date = P.CalendarDate.of(input.effectiveFrom),
        d = system.definitionOn(date);
      if (!d) throw new P.ValidationError("work_system_not_effective");
      checkOperational(d, deps.capabilities);
      if (date.isBefore(e.hireDate) || (e.retireDate && date.isAfter(e.retireDate)))
        throw new P.ValidationError("assignment_date_outside_employment");
      const employment = await tx.employmentHistories.findByEmployee(t, eid),
        terms = employment?.termsOn(date);
      if (!terms) throw new P.ConflictError("employment_not_configured");
      const w = await workplace(actor, terms.workplaceId.value),
        rule = await tx.workRules.findByWorkplace(t, w.id),
        r = rule?.termsOn(date);
      if (!r) throw new P.ConflictError("work_rule_not_configured");
      A.requireOperationalWorkplace(w);
      A.requireOperationalRule(r);
      const anchor = d.flex?.operationReview?.settlementAnchorDate;
      if (
        anchor &&
        !A.PayrollMonth.containing(P.CalendarDate.of(anchor), r.closingDay)
          .period(r.closingDay)
          .start.equals(P.CalendarDate.of(anchor))
      )
        throw new P.ValidationError("flex_anchor_not_period_start");
      if (anchor && date.value < anchor) throw new P.ValidationError("flex_settlement_not_effective");
      const old = await tx.attendanceAssignments.findByEmployee(t, eid);
      tx.revision.expect(t, readGeneration);
      requireVersion(old?.version.value, input.expectedVersion);
      if (!old && input.correctionReason !== undefined) throw new P.NotFoundError("future_setting_version_not_found");
      if (old) future(date, w.timeZone);
      if (old) {
        const previousTerms = old.history.latest.value,
          previousSystem = await tx.workSystems.findById(t, previousTerms.workSystemId),
          previousDefinition = previousSystem?.definitionOn(date);
        if (!previousDefinition) throw new P.ConflictError("work_system_not_effective");
        if (previousDefinition.kind.value !== d.kind.value)
          throw new P.ValidationError("work_system_kind_change_not_supported");
        if (previousDefinition.flex) {
          const start = previousDefinition.flex.operationReview?.settlementAnchorDate
              ? P.CalendarDate.of(previousDefinition.flex.operationReview.settlementAnchorDate)
              : old.history.latest.effectiveFrom,
            base = A.PayrollMonth.containing(start, r.closingDay),
            next = A.PayrollMonth.containing(date, r.closingDay),
            distance = (next.year - base.year) * 12 + next.month - base.month;
          if (distance % previousDefinition.flex.settlementMonths.value !== 0)
            throw new P.ValidationError("assignment_not_settlement_start");
        }
      }
      if (old && !A.PayrollMonth.containing(date, r.closingDay).period(r.closingDay).start.equals(date))
        throw new P.ValidationError("assignment_not_period_start");
      const method =
        input.leaveGrantMethod === "hire_date"
          ? A.LeaveGrantMethod.hireDate()
          : input.leaveGrantMethod.startsWith("fixed_date:")
            ? A.LeaveGrantMethod.fixedDate(input.leaveGrantMethod.slice(11))
            : null;
      if (!method) throw new P.ValidationError("invalid_leave_grant_method");
      // 前倒し/分割付与の重複義務期間を未検証のまま運用へ解放しない。
      if (method.kind !== "hire_date") throw new P.ValidationError("advanced_leave_grant_support_pending");
      const grantClass = A.LeaveGrantClass.of(input.leaveGrantClass);
      const calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
      const pattern = calendar?.patternOn(date);
      if (!pattern) throw new P.ConflictError("calendar_not_configured");
      const legalDay = r.legalHoliday.day!.value;
      const contractualDays = d.fixedWeekdays
        ? d.fixedWeekdays.filter((day) => day.schedule !== null).length
        : Array.from({ length: 7 }, (_, day) => A.DayOfWeek.of(day).value).filter(
            (day) => day !== legalDay && !pattern.holidayWeekdays.has(day),
          ).length;
      const weeklySeconds = d.fixedWeekdays
        ? d.fixedWeekdays.reduce((sum, day) => sum + (day.schedule?.workSeconds ?? 0), 0)
        : d.schedule
          ? d.schedule.workSeconds * contractualDays
          : (input.weeklyContractSeconds ?? null);
      if (d.kind.value === "fixed" && input.weeklyWorkdays !== null && contractualDays !== input.weeklyWorkdays)
        throw new P.ValidationError("weekly_workdays_schedule_mismatch");
      if (d.fixedWeekdays && d.scheduleOn(r.legalHoliday.day!.value) !== null)
        throw new P.ValidationError("fixed_weekday_legal_holiday_conflict");
      if (input.weeklyContractSeconds != null && weeklySeconds !== input.weeklyContractSeconds)
        throw new P.ValidationError("weekly_contract_schedule_mismatch");
      if (grantClass.value !== "full") {
        if (weeklySeconds === null) throw new P.ValidationError("leave_qualification_hours_required");
        A.LeaveQualification.of({
          weeklySeconds,
          weeklyWorkdays: input.weeklyWorkdays,
          annualWorkdays: input.annualWorkdays ?? null,
        }).requireClass(grantClass);
      }
      const value = A.AttendanceTerms.of({
        workSystemId: system.id,
        leaveGrantClass: grantClass,
        leaveGrantMethod: method,
        weeklyWorkdays: input.weeklyWorkdays === null ? null : A.WeeklyWorkdays.of(input.weeklyWorkdays),
        annualWorkdays: input.annualWorkdays ?? null,
        weeklyContractSeconds: weeklySeconds,
        hourlyLeaveAgreement:
          input.hourlyLeaveAgreement == null ? null : A.HourlyLeaveAgreement.of(input.hourlyLeaveAgreement),
      });
      requireHourlyLeaveConversion(d, value.hourlyLeaveAgreement);
      if (old) {
        await guardOpenPeriod(tx, t, w.id, date, deps.ids);
        if (input.correctionReason === undefined) {
          old.change(date, value, now());
          tx.attendanceAssignments.update(old);
        } else {
          const meta = correctionMeta(actor, input.correctionReason);
          old.replaceFuture(date, value, todayAt(w.timeZone), meta.at);
          tx.attendanceAssignments.correctFuture(old, date, meta);
        }
        recordChanges(tx, actor, old);
      } else {
        if (!date.equals(e.hireDate)) throw new P.ValidationError("assignment_must_start_at_hire");
        const a = A.AttendanceAssignment.start({
          employeeId: eid,
          tenantId: t,
          effectiveFrom: date,
          terms: value,
          now: now(),
        });
        tx.attendanceAssignments.add(a);
        recordChanges(tx, actor, a);
      }
      await tx.commit();
      return this.getAssignment(actor, id);
    },

    async cancelFuture(
      actor: Actor,
      input: {
        kind: "work_system" | "work_rule" | "holiday_calendar" | "attendance_assignment";
        id: string;
        effectiveFrom: string;
        expectedVersion: number;
        reason: string;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      tx.revision.expect(t, await tx.revision.read(t));
      const date = P.CalendarDate.of(input.effectiveFrom),
        meta = correctionMeta(actor, input.reason);
      if (input.kind === "work_system") {
        const system = await tx.workSystems.findById(t, A.WorkSystemId.of(input.id));
        if (!system) throw new P.NotFoundError("work_system_not_found");
        requireVersion(system.version.value, input.expectedVersion);
        const today = await guardSystem(tx, actor, date);
        await guardSystemContract(tx, actor, system, date, null);
        system.cancelFuture(date, today, meta.at);
        tx.workSystems.correctFuture(system, date, meta);
        recordChanges(tx, actor, system);
      } else if (input.kind === "attendance_assignment") {
        const id = P.EmployeeId.of(input.id);
        requireOtherEmployee(actor, id);
        if (!(await tx.employees.findById(t, id))) throw new P.NotFoundError("employee_not_found");
        const assignment = await tx.attendanceAssignments.findByEmployee(t, id);
        if (!assignment) throw new P.NotFoundError("attendance_not_found");
        requireVersion(assignment.version.value, input.expectedVersion);
        const employment = await tx.employmentHistories.findByEmployee(t, id),
          terms = employment?.termsOn(date);
        if (!terms) throw new P.ConflictError("employment_not_configured");
        const w = await workplace(actor, terms.workplaceId.value);
        future(date, w.timeZone);
        await guardOpenPeriod(tx, t, w.id, date, deps.ids);
        assignment.cancelFuture(date, todayAt(w.timeZone), meta.at);
        tx.attendanceAssignments.correctFuture(assignment, date, meta);
        recordChanges(tx, actor, assignment);
      } else if (input.kind === "work_rule" || input.kind === "holiday_calendar") {
        const w = await workplace(actor, input.id);
        future(date, w.timeZone);
        await guardOpenPeriod(tx, t, w.id, date, deps.ids);
        if (input.kind === "work_rule") {
          const rule = await tx.workRules.findByWorkplace(t, w.id);
          if (!rule) throw new P.NotFoundError("work_rule_not_found");
          requireVersion(rule.version.value, input.expectedVersion);
          rule.cancelFuture(date, todayAt(w.timeZone), meta.at);
          tx.workRules.correctFuture(rule, date, meta);
          recordChanges(tx, actor, rule);
        } else {
          const calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
          if (!calendar) throw new P.NotFoundError("calendar_not_found");
          requireVersion(calendar.version.value, input.expectedVersion);
          calendar.cancelFuture(date, todayAt(w.timeZone), meta.at);
          tx.holidayCalendars.correctFuture(calendar, date, meta);
          recordChanges(tx, actor, calendar);
        }
      } else throw new P.ValidationError("invalid_future_setting_kind");
      await tx.commit();
      return { cancelled: true as const };
    },

    async listOverrides(actor: Actor, id: string, input: { from: string; to: string }) {
      actor.membership.authorize("attendance.manage");
      const w = await workplace(actor, id),
        from = P.CalendarDate.of(input.from),
        to = P.CalendarDate.of(input.to);
      if (to.isBefore(from) || to.isAfter(from.plusDays(366))) throw new P.ValidationError("invalid_calendar_range");
      return (await deps.uow.begin().calendarOverrides.listByWorkplace(actor.membership.tenantId, w.id, from, to)).map(
        (o) => ({ id: o.id.value, date: o.date.value, kind: o.kind.value }),
      );
    },
    async removeOverride(actor: Actor, id: string, input: { overrideId: string; date: string }) {
      actor.membership.authorize("attendance.manage");
      const w = await workplace(actor, id),
        date = P.CalendarDate.of(input.date),
        oid = A.CalendarOverrideId.of(input.overrideId);
      future(date, w.timeZone);
      const tx = deps.uow.begin(),
        o = (await tx.calendarOverrides.listByWorkplace(actor.membership.tenantId, w.id, date, date)).find((item) =>
          item.id.equals(oid),
        );
      if (!o) throw new P.NotFoundError("calendar_override_not_found");
      await guardOpenPeriod(tx, actor.membership.tenantId, w.id, date, deps.ids);
      o.remove(now());
      tx.calendarOverrides.remove(o);
      recordChanges(tx, actor, o);
      await tx.commit();
      return { removed: true };
    },
    async setOverride(actor: Actor, id: string, input: { date: string; kind: string }) {
      actor.membership.authorize("attendance.manage");
      const w = await workplace(actor, id),
        date = P.CalendarDate.of(input.date);
      future(date, w.timeZone);
      const tx = deps.uow.begin();
      const rule = (await tx.workRules.findByWorkplace(actor.membership.tenantId, w.id))?.termsOn(date);
      if (!rule) throw new P.ConflictError("work_rule_not_configured");
      A.requireOperationalRule(rule);
      if (rule.legalHoliday.day?.value === date.weekday && input.kind !== "legal_holiday")
        throw new P.ValidationError("legal_holiday_transfer_requires_workflow");
      const o = A.CalendarOverride.set({
        id: A.CalendarOverrideId.of(deps.ids.next()),
        tenantId: actor.membership.tenantId,
        workplaceId: w.id,
        date,
        kind: A.CalendarDayKind.of(input.kind),
        createdAt: now(),
      });
      await guardOpenPeriod(tx, actor.membership.tenantId, w.id, date, deps.ids);
      tx.calendarOverrides.add(o);
      recordChanges(tx, actor, o);
      await tx.commit();
      return { id: o.id.value, date: o.date.value, kind: o.kind.value };
    },

    async listShifts(actor: Actor, id: string, input: { from: string; to: string }) {
      const employeeId = P.EmployeeId.of(id);
      actor.membership.authorize("attendance.view", { employeeId });
      const from = P.CalendarDate.of(input.from),
        to = P.CalendarDate.of(input.to);
      if (to.isBefore(from) || to.isAfter(from.plusDays(366))) throw new P.ValidationError("invalid_calendar_range");
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId;
      if (!(await tx.employees.findById(t, employeeId))) throw new P.NotFoundError("employee_not_found");
      return (await tx.shifts.listCurrent(t, employeeId, from, to)).map((s) => ({
        id: s.id.value,
        date: s.date.value,
        schedule: s.schedule?.engine ?? null,
      }));
    },
    async assignShift(
      actor: Actor,
      id: string,
      input: {
        date: string;
        schedule: { start: number; end: number; breakSeconds: number } | null;
        replacesId: string | null;
      },
    ) {
      actor.membership.authorize("attendance.manage");
      const eid = P.EmployeeId.of(id),
        tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        e = await tx.employees.findById(t, eid);
      if (!e) throw new P.NotFoundError("employee_not_found");
      const date = P.CalendarDate.of(input.date),
        employment = await tx.employmentHistories.findByEmployee(t, eid),
        terms = employment?.termsOn(date);
      if (!terms) throw new P.ConflictError("employment_not_configured");
      const w = await workplace(actor, terms.workplaceId.value);
      future(date, w.timeZone);
      const a = await tx.attendanceAssignments.findByEmployee(t, eid),
        at = a?.termsOn(date),
        system = at ? await tx.workSystems.findById(t, at.workSystemId) : null;
      if (system?.definitionOn(date)?.kind.value !== "monthly_variable")
        throw new P.ValidationError("shift_requires_monthly_variable");
      if (date.isBefore(e.hireDate) || (e.retireDate && date.isAfter(e.retireDate)))
        throw new P.ValidationError("shift_date_outside_employment");
      const rule = await tx.workRules.findByWorkplace(t, w.id),
        r = rule?.termsOn(date);
      if (!r) throw new P.ConflictError("work_rule_not_configured");
      const start = A.PayrollMonth.containing(date, r.closingDay).period(r.closingDay).start;
      if (!start.isAfter(P.CalendarDate.of(deps.time.dateAt(deps.clock.now(), w.timeZone.value))))
        throw new P.ValidationError("shift_period_already_started");
      await guardOpenPeriod(tx, t, w.id, date, deps.ids);
      const schedule = input.schedule === null ? null : A.DaySchedule.of(input.schedule),
        shiftId = A.ShiftAssignmentId.of(deps.ids.next());
      let s: A.ShiftAssignment;
      if (input.replacesId !== null) {
        const old = await tx.shifts.findById(t, A.ShiftAssignmentId.of(input.replacesId));
        if (!old || !old.employeeId.equals(eid) || !old.date.equals(date)) throw new P.NotFoundError("shift_not_found");
        s = old.supersede({ id: shiftId, schedule, now: now() });
        tx.shifts.markSuperseded(old);
        recordChanges(tx, actor, old);
      } else
        s = A.ShiftAssignment.assign({ id: shiftId, tenantId: t, employeeId: eid, date, schedule, createdAt: now() });
      tx.shifts.add(s);
      recordChanges(tx, actor, s);
      await tx.commit();
      return { id: s.id.value, date: s.date.value, schedule: s.schedule?.engine ?? null };
    },
  };
}
