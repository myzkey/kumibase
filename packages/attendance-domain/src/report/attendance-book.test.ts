import { describe, expect, it } from "vitest";

import { ClosingPeriod } from "../closing/closing-period.ts";
import { ClosingPeriodId, WorkDuration } from "../shared/values.ts";
import { t, tenantId, userId, uuid } from "../test-helpers.ts";
import { AttendanceBook, AttendanceDay } from "./attendance-book.ts";
import { fixture } from "./test-helpers.ts";
describe("出勤簿", () => {
  it("全日の日付・秒単位の区分を残し、計算入力の後続変更に影響されない", () => {
    const f = fixture();
    expect(f.book.days).toHaveLength(30);
    expect(f.book.totals.get("workedSeconds").seconds).toBe(61);
    f.calculation.days[0]!.workedSeconds = 999;
    expect(f.book.days[0]!.get("workedSeconds").seconds).toBe(61);
    expect(Object.isFrozen(f.book.days)).toBe(true);
  });
  it("退勤のない勤務を推測せず、警告とゼロの実績を保持する", () => {
    const f = fixture({ kind: "fixed" }, true);
    expect(f.book.warnings.some((w) => w.code === "missing_clock_out")).toBe(true);
    expect(f.book.totals.get("workedSeconds").seconds).toBe(0);
  });
  it("期間の日付の欠落・集計との不整合・重複区間を拒否する", () => {
    const f = fixture();
    expect(() =>
      AttendanceBook.capture({ ...f, calculation: { ...f.calculation, days: f.calculation.days.slice(1) } }),
    ).toThrow(/attendance_book_period_mismatch/);
    expect(() =>
      AttendanceBook.capture({
        ...f,
        calculation: { ...f.calculation, totals: { ...f.calculation.totals, workedSeconds: 62, statutorySeconds: 62 } },
      }),
    ).toThrow(/attendance_book_totals_mismatch/);
    const day = f.calculation.days[0]!,
      interval = day.workIntervals[0]!;
    expect(() => AttendanceDay.of({ ...day, workIntervals: [interval, interval] })).toThrow(
      /overlapping_work_intervals/,
    );
    expect(() => WorkDuration.ofSeconds(-1)).toThrow(/duration/);
  });
  it("締めた同じ会社・事業場・月度にだけ写しを作り、フレックス情報を保持する", () => {
    const f = fixture({ kind: "flex", settlement: { months: 1, index: 0, prior: [] }, frameBasis: "statutory" });
    const p = ClosingPeriod.open({
      id: ClosingPeriodId.of(uuid()),
      tenantId: f.employee.tenantId,
      workplaceId: f.workplace.id,
      month: f.month,
    });
    expect(() => f.book.snapshot(p)).toThrow(/period_not_closed/);
    p.close({ by: userId(), now: t(1) });
    const snapshot = f.book.snapshot(p);
    expect(snapshot.flex?.toJSON()).toEqual(f.calculation.flex);
    const other = ClosingPeriod.open({
      id: ClosingPeriodId.of(uuid()),
      tenantId: tenantId(),
      workplaceId: f.workplace.id,
      month: f.month,
    });
    other.close({ by: userId(), now: t(2) });
    expect(() => f.book.snapshot(other)).toThrow(/closing_book_mismatch/);
  });
});
