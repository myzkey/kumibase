import { mandatoryLeaveStatus, rejectedUsageIds, type AnnualLeaveRuleProvider } from "@kumibase/attendance-leave";
import { CalendarDate, ValidationError } from "@kumibase/platform-domain";

import { LeaveDayCount } from "../shared/values.ts";
import { LeaveBalance, type LeaveGrant, type LeaveUsage } from "./leave.ts";

/** 年5日などの取得確保義務の追跡。未来の取得・取消し・残高不足の取得を実績に含めない。 */
export class LeaveObligation {
  private constructor(
    readonly grant: LeaveGrant,
    readonly deadline: CalendarDate,
    readonly required: LeaveDayCount,
    readonly taken: LeaveDayCount,
    readonly remaining: LeaveDayCount,
    readonly status: "not_applicable" | "upcoming" | "satisfied" | "overdue",
  ) {}
  static assess(input: {
    grant: LeaveGrant;
    /** 上乗せ付与がある場合も、法定付与日数だけで年5日の対象を判定する。 */
    statutoryGrantDays: number;
    grants: readonly LeaveGrant[];
    usages: readonly LeaveUsage[];
    hoursPerDay: number;
    unitHours: number | null;
    unitHoursHistory?: readonly { effectiveFrom: string; unitHours: number | null }[];
    rules: AnnualLeaveRuleProvider;
    on: CalendarDate;
    hoursPerDayHistory?: readonly { effectiveFrom: string; hoursPerDay: number }[];
    yearStarts?: readonly string[];
  }): LeaveObligation {
    if (!input.grants.some((g) => g.id.equals(input.grant.id))) throw new ValidationError("obligation_grant_missing");
    for (const x of [input.grant, ...input.grants, ...input.usages])
      if (!x.tenantId.equals(input.grant.tenantId) || !x.employeeId.equals(input.grant.employeeId))
        throw new ValidationError("leave_subject_mismatch");
    const active = input.usages.filter((u) => u.isActive && !u.date.isAfter(input.on));
    const byDate = new Map<string, { days: number; hours: number }>();
    for (const usage of active) {
      const previous = byDate.get(usage.date.value) ?? { days: 0, hours: 0 };
      const count = {
        days: previous.days + (usage.unit.value === "day" ? 1 : usage.unit.value === "half" ? 0.5 : 0),
        hours: previous.hours + (usage.unit.value === "hours" ? usage.hours!.value : 0),
      };
      // 時間年休の1日換算値は協定上の平均で、取得日の実所定時間ではない。
      // 時間との正確な重複は、その日の所定を知るApplication層が検証する。
      if (count.days > 1 || (count.days === 1 && count.hours > 0)) throw new ValidationError("overlapping_leave_usage");
      byDate.set(usage.date.value, count);
    }
    const ledger = LeaveBalance.compute({
      employeeId: input.grant.employeeId,
      grants: input.grants,
      usages: active,
      hoursPerDay: input.hoursPerDay,
      unitHours: input.unitHours,
      ...(input.unitHoursHistory === undefined ? {} : { unitHoursHistory: input.unitHoursHistory }),
      rules: input.rules,
      asOf: input.on.value,
      ...(input.hoursPerDayHistory === undefined ? {} : { hoursPerDayHistory: input.hoursPerDayHistory }),
      ...(input.yearStarts === undefined ? {} : { yearStarts: input.yearStarts }),
    });
    const result = mandatoryLeaveStatus({
      grant: input.grant.toEngine(),
      statutoryGrantDays: input.statutoryGrantDays,
      usages: active.map((u) => u.toEngine()),
      rejectedUsageIds: rejectedUsageIds(ledger),
      asOf: input.on.value,
      rules: input.rules,
    });
    const deadline = CalendarDate.of(result.periodEnd).plusDays(-1);
    return new LeaveObligation(
      input.grant,
      deadline,
      LeaveDayCount.of(result.requiredDays),
      LeaveDayCount.of(result.takenDays),
      LeaveDayCount.of(result.remainingDays),
      !result.applies
        ? "not_applicable"
        : result.remainingDays === 0
          ? "satisfied"
          : input.on.isAfter(deadline)
            ? "overdue"
            : "upcoming",
    );
  }
  get requiredDays(): number {
    return this.required.value;
  }
  get takenDays(): number {
    return this.taken.value;
  }
  get remainingDays(): number {
    return this.remaining.value;
  }
}
