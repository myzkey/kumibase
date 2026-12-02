import { type CalendarDate, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { CalendarDayKind, CalendarOverrideId, ClosingDay, DayOfWeek, DaysOfWeek } from "../shared/values.ts";
import { d, t, tenantId, uuid, workplaceId } from "../test-helpers.ts";
import { LegalHolidayRule, WorkRule } from "../work-rule/work-rule.ts";
import { CalendarOverride, HolidayCalendar, HolidayPattern, WorkCalendar } from "./holiday-calendar.ts";

const tid = tenantId();
const wid = workplaceId();
const terms = (legal: LegalHolidayRule) => ({
  weekStart: DayOfWeek.of(0),
  closingDay: ClosingDay.endOfMonth(),
  autoDeductBreak: false,
  legalHoliday: legal,
});
const rule = (legal = LegalHolidayRule.weekday(DayOfWeek.of(0))) =>
  WorkRule.start({ workplaceId: wid, tenantId: tid, effectiveFrom: d("2026-04-01"), terms: terms(legal), now: t(1) });
// 土日休み、祝日も休み
const calendar = (weekdays = [0, 6]) =>
  HolidayCalendar.start({
    workplaceId: wid,
    tenantId: tid,
    effectiveFrom: d("2026-04-01"),
    pattern: HolidayPattern.of(DaysOfWeek.of(weekdays), true),
    now: t(1),
  });
const override = (date: string, kind: string) =>
  CalendarOverride.set({
    id: CalendarOverrideId.of(uuid()),
    tenantId: tid,
    workplaceId: wid,
    date: d(date),
    kind: CalendarDayKind.of(kind),
    createdAt: t(1),
  });
const holidays = { isHoliday: (date: CalendarDate) => date.value === "2026-04-29" };

describe("勤務の暦", () => {
  it("法定休日の曜日 > 所定休日の曜日・祝日。個別の指定はそれより優先する", () => {
    const cal = new WorkCalendar(
      rule(),
      calendar(),
      [override("2026-04-05", "workday"), override("2026-04-08", "holiday")],
      holidays,
    );
    // 2026-04-04(土) 所定休日
    expect(cal.dayOn(d("2026-04-04"))).toEqual({ legalHoliday: false, scheduledHoliday: true });
    // 2026-04-12(日) 法定休日
    expect(cal.dayOn(d("2026-04-12"))).toEqual({ legalHoliday: true, scheduledHoliday: true });
    // 2026-04-05(日) を出勤日に振り替え
    expect(cal.dayOn(d("2026-04-05"))).toEqual({ legalHoliday: false, scheduledHoliday: false });
    // 2026-04-08(水) を会社の休日に
    expect(cal.dayOn(d("2026-04-08"))).toEqual({ legalHoliday: false, scheduledHoliday: true });
    // 2026-04-29(水) 祝日
    expect(cal.dayOn(d("2026-04-29"))).toEqual({ legalHoliday: false, scheduledHoliday: true });
    // 規則の適用前
    expect(cal.dayOn(d("2026-03-31"))).toBeNull();
  });

  it("休日が1日も無い週を見つける(労基法35条)", () => {
    const cal = new WorkCalendar(
      rule(),
      calendar([0]),
      // 2026-04-12(日) から始まる週の日曜を出勤日に振り替え、代わりの休日を置かない
      [override("2026-04-12", "workday")],
      holidays,
    );
    expect(cal.weeksWithoutHoliday(d("2026-04-05"), d("2026-04-25")).map((x) => x.value)).toEqual(["2026-04-12"]);
  });

  it("法定休日を暦で指定する場合は、指定した日だけが法定休日", () => {
    const cal = new WorkCalendar(
      rule(LegalHolidayRule.calendar()),
      calendar(),
      [override("2026-04-08", "legal_holiday")],
      holidays,
    );
    expect(cal.dayOn(d("2026-04-12"))?.legalHoliday).toBe(false);
    expect(cal.dayOn(d("2026-04-08"))?.legalHoliday).toBe(true);
  });

  it("事業場の違う規則・カレンダー・指定は組み合わせられない", () => {
    const other = HolidayCalendar.start({
      workplaceId: workplaceId(),
      tenantId: tid,
      effectiveFrom: d("2026-04-01"),
      pattern: HolidayPattern.of(DaysOfWeek.of([0]), false),
      now: t(1),
    });
    expect(() => new WorkCalendar(rule(), other, [], holidays)).toThrow(ValidationError);
  });

  it("7曜日すべてを所定休日にはできない", () => {
    expect(() => HolidayPattern.of(DaysOfWeek.of([0, 1, 2, 3, 4, 5, 6]), false)).toThrow(ValidationError);
  });
});

describe("就業規則", () => {
  it("版の切り替えは、それまでの締め日での月度の初日に限る", () => {
    const r = WorkRule.start({
      workplaceId: wid,
      tenantId: tid,
      effectiveFrom: d("2026-04-21"),
      terms: { ...terms(LegalHolidayRule.weekday(DayOfWeek.of(0))), closingDay: ClosingDay.of(20) },
      now: t(1),
    });
    expect(() => r.revise(d("2026-06-01"), terms(LegalHolidayRule.calendar()), t(2))).toThrow(ValidationError);
    // 20日締めの月度の初日(21日)なら、月末締めに変えられる
    r.revise(d("2026-06-21"), terms(LegalHolidayRule.calendar()), t(2));
    expect(r.payrollMonthOf(d("2026-06-20"))?.value).toBe("2026-06");
    expect(r.payrollMonthOf(d("2026-06-21"))?.value).toBe("2026-06");
    expect(r.payrollMonthOf(d("2026-07-01"))?.value).toBe("2026-07");
    expect(() =>
      WorkRule.start({
        workplaceId: wid,
        tenantId: tid,
        effectiveFrom: d("2026-04-02"),
        terms: terms(LegalHolidayRule.calendar()),
        now: t(1),
      }),
    ).toThrow(ValidationError);
  });
});
