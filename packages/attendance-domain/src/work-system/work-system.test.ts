import { ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { AttendanceTerms } from "../assignment/attendance-assignment.ts";
import {
  DaySchedule,
  FlexFrameBasis,
  LeaveGrantClass,
  LeaveGrantMethod,
  SettlementMonths,
  WeeklyWorkdays,
  WorkDuration,
  WorkSystemId,
  WorkSystemKind,
  WorkSystemName,
} from "../shared/values.ts";
import { d, H, t, tenantId, uuid } from "../test-helpers.ts";
import { WorkSystem, WorkSystemDefinition } from "./work-system.ts";

const nineToSix = DaySchedule.of({ start: 9 * H, end: 18 * H, breakSeconds: H });
const flex = WorkSystemDefinition.flexTime({
  settlementMonths: SettlementMonths.of(3),
  frameBasis: FlexFrameBasis.of("statutory"),
  contractSeconds: null,
});

describe("勤務制度", () => {
  it("定めは版で持ち、過去の日は当時の定めのまま", () => {
    const w = WorkSystem.create({
      id: WorkSystemId.of(uuid()),
      tenantId: tenantId(),
      name: WorkSystemName.of("本社 9-18"),
      effectiveFrom: d("2026-04-01"),
      definition: WorkSystemDefinition.fixed(nineToSix),
      now: t(1),
    });
    w.revise(d("2026-10-01"), flex, t(2));
    expect(w.definitionOn(d("2026-03-31"))).toBeNull();
    expect(w.definitionOn(d("2026-09-30"))?.schedule?.equals(nineToSix)).toBe(true);
    expect(w.definitionOn(d("2026-10-01"))?.kind.value).toBe("flex");
    expect(() => w.revise(d("2026-09-01"), WorkSystemDefinition.monthlyVariable(), t(3))).toThrow(ValidationError);
    expect(w.pullEvents().map((e) => e.type.value)).toEqual(["work_system.create", "work_system.revise"]);
  });

  it("種類と中身の組み合わせが合わない定めは、読み込みの時点で拒否する", () => {
    const k = (v: string) => WorkSystemKind.of(v);
    expect(WorkSystemDefinition.reconstitute({ kind: k("fixed"), schedule: nineToSix, flex: null }).kind.value).toBe(
      "fixed",
    );
    expect(() => WorkSystemDefinition.reconstitute({ kind: k("fixed"), schedule: null, flex: null })).toThrow(
      ValidationError,
    );
    expect(() =>
      WorkSystemDefinition.reconstitute({ kind: k("monthly_variable"), schedule: nineToSix, flex: null }),
    ).toThrow(ValidationError);
    expect(() => WorkSystemDefinition.reconstitute({ kind: k("flex"), schedule: null, flex: null })).toThrow(
      ValidationError,
    );
    expect(() =>
      WorkSystemDefinition.flexTime({
        settlementMonths: SettlementMonths.of(1),
        frameBasis: FlexFrameBasis.of("statutory"),
        contractSeconds: WorkDuration.zero(),
      }),
    ).toThrow(ValidationError);
  });
});

describe("勤怠の割り当て", () => {
  const base = { workSystemId: WorkSystemId.of(uuid()), leaveGrantMethod: LeaveGrantMethod.hireDate() };

  it("比例付与の区分は、週の所定労働日数と一致しなければならない", () => {
    expect(
      AttendanceTerms.of({
        ...base,
        leaveGrantClass: LeaveGrantClass.of("days3"),
        weeklyWorkdays: WeeklyWorkdays.of(3),
      }).leaveGrantClass.value,
    ).toBe("days3");
    expect(() =>
      AttendanceTerms.of({
        ...base,
        leaveGrantClass: LeaveGrantClass.of("days3"),
        weeklyWorkdays: WeeklyWorkdays.of(4),
      }),
    ).toThrow(ValidationError);
    expect(() =>
      AttendanceTerms.of({ ...base, leaveGrantClass: LeaveGrantClass.of("days2"), weeklyWorkdays: null }),
    ).toThrow(ValidationError);
    // 週30時間以上なら、日数が少なくても通常の付与
    expect(
      AttendanceTerms.of({ ...base, leaveGrantClass: LeaveGrantClass.of("full"), weeklyWorkdays: WeeklyWorkdays.of(4) })
        .leaveGrantClass.value,
    ).toBe("full");
  });
});
