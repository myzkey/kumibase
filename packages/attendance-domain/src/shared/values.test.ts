import { CalendarDate, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_LIMITS,
  AttendanceRatio,
  ClosingDay,
  Comment,
  DaySchedule,
  DaysOfWeek,
  EngineVersion,
  GeoPoint,
  IpAddress,
  LeaveDays,
  LeaveGrantMethod,
  LeaveHours,
  PayrollMonth,
  PunchEventId,
  PunchKind,
  Reason,
  SettlementMonths,
  UserAgent,
  WorkDuration,
  WorkSystemId,
} from "./values.ts";

const H = 3600;

describe("勤怠の値オブジェクト", () => {
  it("ID は種類ごとに別のクラスで、種類が違えば等しくない", () => {
    const raw = crypto.randomUUID();
    expect(PunchEventId.of(raw).equals(PunchEventId.of(raw.toUpperCase()))).toBe(true);
    expect(PunchEventId.of(raw).equals(WorkSystemId.of(raw))).toBe(false);
    expect(() => PunchEventId.of("p-1")).toThrow(ValidationError);
    // 型でも区別する(取り違えはコンパイルで止まる)
    // @ts-expect-error -- 打刻の ID を勤務制度の ID として使えない
    const wrong: WorkSystemId = PunchEventId.of(raw);
    expect(wrong).toBeDefined();
    // 取り出して渡しても動く(this に頼らない)
    // oxlint-disable-next-line typescript/unbound-method -- 取り出して使えることの確認
    expect([raw].map(PunchEventId.of)[0]).toBeInstanceOf(PunchEventId);
    // oxlint-disable-next-line typescript/unbound-method -- 取り出して使えることの確認
    expect(["clock_in"].map(PunchKind.of)[0]?.value).toBe("clock_in");
  });

  it("所定の勤務: 始業は 0〜24 時未満、終業は始業より後で 24 時間以内、休憩は拘束時間より短い", () => {
    const s = DaySchedule.of({ start: 9 * H, end: 18 * H, breakSeconds: H });
    expect(s.workSeconds).toBe(8 * H);
    // 夜勤(22時〜翌7時)
    expect(DaySchedule.of({ start: 22 * H, end: 31 * H, breakSeconds: H }).workSeconds).toBe(8 * H);
    for (const bad of [
      { start: -1, end: 8 * H, breakSeconds: 0 },
      { start: 24 * H, end: 25 * H, breakSeconds: 0 },
      { start: 9 * H, end: 9 * H, breakSeconds: 0 },
      { start: 9 * H, end: 33 * H + 1, breakSeconds: 0 },
      { start: 9 * H, end: 10 * H, breakSeconds: H },
      { start: 9 * H, end: 18 * H, breakSeconds: 0.5 },
    ])
      expect(() => DaySchedule.of(bad), JSON.stringify(bad)).toThrow(ValidationError);
  });

  it("締め日は月末(0)か 1〜28 日", () => {
    expect(ClosingDay.of(0).value).toBe(0);
    expect(ClosingDay.of(28).value).toBe(28);
    for (const bad of [-1, 29, 31, 1.5]) expect(() => ClosingDay.of(bad)).toThrow(ValidationError);
  });

  it("月度: 締め日の翌日から次の締め日まで。月度の名前は終わりの年月", () => {
    const c20 = ClosingDay.of(20);
    expect(PayrollMonth.containing(CalendarDate.of("2026-04-20"), c20).value).toBe("2026-04");
    expect(PayrollMonth.containing(CalendarDate.of("2026-04-21"), c20).value).toBe("2026-05");
    expect(PayrollMonth.containing(CalendarDate.of("2026-12-21"), c20).value).toBe("2027-01");
    const p = PayrollMonth.of("2026-05").period(c20);
    expect([p.start.value, p.end.value]).toEqual(["2026-04-21", "2026-05-20"]);
    const eom = PayrollMonth.of("2028-02").period(ClosingDay.endOfMonth());
    expect([eom.start.value, eom.end.value]).toEqual(["2028-02-01", "2028-02-29"]);
    for (const bad of ["2026-13", "2026-4", "0999-01", "2026-00"])
      expect(() => PayrollMonth.of(bad), bad).toThrow(ValidationError);
  });

  it("有給の日数は 0.5 日刻みで上限まで、時間は整数", () => {
    expect(LeaveDays.of(0.5).value).toBe(0.5);
    expect(LeaveDays.of(ATTENDANCE_LIMITS.leaveGrantDays.max).value).toBe(40);
    for (const bad of [0, -1, 0.3, 40.5, Number.NaN]) expect(() => LeaveDays.of(bad)).toThrow(ValidationError);
    expect(LeaveHours.of(1).value).toBe(1);
    for (const bad of [0, 24, 1.5]) expect(() => LeaveHours.of(bad)).toThrow(ValidationError);
  });

  it("付与日の決め方: 基準日は実在する月日で、2月29日は選べない", () => {
    expect(LeaveGrantMethod.fixedDate("04-01").engine).toEqual({ kind: "fixed_date", monthDay: "04-01" });
    expect(LeaveGrantMethod.hireDate().engine).toEqual({ kind: "hire_date" });
    for (const bad of ["02-29", "02-30", "4-1", "13-01"])
      expect(() => LeaveGrantMethod.fixedDate(bad), bad).toThrow(ValidationError);
  });

  it("出勤率: 出勤日は全労働日以下。全労働日が 0 なら率は無い", () => {
    expect(AttendanceRatio.of(8, 10).rate).toBe(0.8);
    expect(AttendanceRatio.of(0, 0).rate).toBeNull();
    expect(() => AttendanceRatio.of(11, 10)).toThrow(ValidationError);
  });

  it("理由・コメントは複数行を許し、上限は 500 文字。改行とタブ以外の制御文字は拒否", () => {
    expect(Reason.of("打刻を\r\n忘れました").value).toBe("打刻を\n忘れました");
    expect(Comment.of("あ".repeat(500)).value).toHaveLength(500);
    expect(() => Comment.of("あ".repeat(501))).toThrow(ValidationError);
    expect(() => Reason.of("  ")).toThrow(ValidationError);
    expect(() => Reason.of("a\u0007b")).toThrow(ValidationError);
  });

  it("打刻の証跡: IP アドレス・User-Agent・位置", () => {
    expect(IpAddress.of("192.0.2.1").value).toBe("192.0.2.1");
    expect(IpAddress.of("2001:DB8::1").value).toBe("2001:db8::1");
    for (const bad of ["256.0.0.1", "1.2.3", "2001::db8::1", "example.com", ""])
      expect(() => IpAddress.of(bad), bad).toThrow(ValidationError);
    expect(UserAgent.of("x".repeat(512)).value).toHaveLength(512);
    expect(() => UserAgent.of("x".repeat(513))).toThrow(ValidationError);
    expect(GeoPoint.of(35.68, 139.76).lat).toBe(35.68);
    for (const [lat, lng] of [
      [91, 0],
      [0, -181],
      [Number.NaN, 0],
    ] as const)
      expect(() => GeoPoint.of(lat, lng)).toThrow(ValidationError);
  });

  it("その他の数・区分", () => {
    expect(DaysOfWeek.of([6, 0, 6]).values).toEqual([0, 6]);
    expect(() => DaysOfWeek.of([7])).toThrow(ValidationError);
    expect(() => SettlementMonths.of(4)).toThrow(ValidationError);
    expect(() => WorkDuration.ofSeconds(-1)).toThrow(ValidationError);
    expect(() => WorkDuration.ofSeconds(WorkDuration.MAX + 1)).toThrow(ValidationError);
    expect(WorkDuration.ofHours(45).seconds).toBe(45 * H);
    expect(() => PunchKind.of("lunch")).toThrow(ValidationError);
    expect(EngineVersion.of("0.3.0+abc").value).toBe("0.3.0+abc");
    expect(() => EngineVersion.of("v 1")).toThrow(ValidationError);
  });
});
