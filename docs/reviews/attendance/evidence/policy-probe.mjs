import * as A from "../../../../packages/attendance-domain/src/index.ts";
// Review-only reproduction. Node >=24: node --experimental-transform-types docs/reviews/attendance/evidence/policy-probe.mjs
import * as P from "../../../../packages/platform-domain/src/index.ts";

const tenantId = P.TenantId.of("11111111-1111-4111-8111-111111111111");
const workplaceId = P.WorkplaceId.of("22222222-2222-4222-8222-222222222222");
const date = (value) => P.CalendarDate.of(value);
const now = P.Timestamp.of(1806534000);
const rule = A.WorkRule.start({
  tenantId,
  workplaceId,
  effectiveFrom: date("2026-12-01"),
  terms: {
    weekStart: A.DayOfWeek.of(1),
    closingDay: A.ClosingDay.endOfMonth(),
    autoDeductBreak: false,
    legalHoliday: A.LegalHolidayRule.calendar(),
  },
  now,
});
const calendar = A.HolidayCalendar.start({
  tenantId,
  workplaceId,
  effectiveFrom: date("2026-12-01"),
  pattern: A.HolidayPattern.of(A.DaysOfWeek.of([]), false),
  now,
});
const workCalendar = new A.WorkCalendar(rule, calendar, [], { isHoliday: () => false });
const proportional = A.AttendanceTerms.of({
  workSystemId: A.WorkSystemId.of("33333333-3333-4333-8333-333333333333"),
  leaveGrantClass: A.LeaveGrantClass.of("days4"),
  leaveGrantMethod: A.LeaveGrantMethod.hireDate(),
  weeklyWorkdays: A.WeeklyWorkdays.of(4),
});
const special = P.Workplace.create({
  id: workplaceId,
  tenantId,
  name: P.WorkplaceName.of("一般業種・常時10人以上を想定（資格の入力欄なし）"),
  specialMeasure: true,
  timeZone: P.TimeZone.of("Asia/Tokyo"),
  now,
});
process.stdout.write(
  JSON.stringify(
    {
      reproduction: "POL-001/POL-003/POL-004; domain only, not HTTP/UI execution",
      calendarWithNoHoliday: {
        dec7: workCalendar.dayOn(date("2026-12-07")),
        warningsFromWeeksWithoutHoliday: workCalendar
          .weeksWithoutHoliday(date("2026-12-07"), date("2026-12-13"))
          .map((d) => d.value),
      },
      specialMeasureAcceptedWithoutIndustryOrHeadcount: special.specialMeasure,
      proportionalAcceptedWithoutWeeklyHours: {
        grantClass: proportional.leaveGrantClass.value,
        weeklyWorkdays: proportional.weeklyWorkdays.value,
      },
      interpretation:
        "The missing qualifications cannot be supplied to these domain APIs. This does not assert that an actual ineligible workplace was deployed or that a grant was posted.",
    },
    null,
    2,
  ) + "\n",
);
