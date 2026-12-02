import { ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { DaySchedule, ShiftAssignmentId } from "../shared/values.ts";
import { d, employeeId, H, t, tenantId, uuid } from "../test-helpers.ts";
import { ShiftAssignment } from "./shift-assignment.ts";

describe("変形労働時間制のシフト", () => {
  it("変更は新しいシフトの追加で表し、古いシフトは置き換え済みになる。置き換え済みは置き換えられない", () => {
    const s = ShiftAssignment.assign({
      id: ShiftAssignmentId.of(uuid()),
      tenantId: tenantId(),
      employeeId: employeeId(),
      date: d("2026-04-01"),
      schedule: DaySchedule.of({ start: 9 * H, end: 19 * H, breakSeconds: H }),
      createdAt: t(1),
    });
    const next = s.supersede({ id: ShiftAssignmentId.of(uuid()), schedule: null, now: t(2) });
    expect(s.isCurrent).toBe(false);
    expect(s.supersededBy?.equals(next.id)).toBe(true);
    expect(next.isCurrent).toBe(true);
    expect(next.schedule).toBeNull();
    expect(next.date.equals(s.date)).toBe(true);
    expect(() => s.supersede({ id: ShiftAssignmentId.of(uuid()), schedule: null, now: t(3) })).toThrow(ValidationError);
    expect(s.pullEvents().map((e) => e.type.value)).toEqual(["shift.assign", "shift.supersede"]);
  });
});
