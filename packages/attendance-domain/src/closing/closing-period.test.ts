import type { CalculationResult, PeriodTotals } from "@kumibase/attendance-engine";
import { ConflictError, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { ClosingEventKind, ClosingPeriodId, EngineVersion, PayrollMonth, Reason } from "../shared/values.ts";
import { employeeId, H, t, tenantId, userId, uuid, workplaceId } from "../test-helpers.ts";
import { AttendanceTotals, ClosingPeriod, ClosingSnapshot } from "./closing-period.ts";

const open = () =>
  ClosingPeriod.open({
    id: ClosingPeriodId.of(uuid()),
    tenantId: tenantId(),
    workplaceId: workplaceId(),
    month: PayrollMonth.of("2026-04"),
  });

const totals = (o: Partial<PeriodTotals> = {}): PeriodTotals => ({
  workedSeconds: 160 * H,
  statutorySeconds: 150 * H,
  withinScheduledSeconds: 150 * H,
  extraWithinStatutorySeconds: 0,
  overtimeSeconds: 10 * H,
  overtimeOver60hSeconds: 0,
  lateNightSeconds: 0,
  legalHolidaySeconds: 0,
  paidLeaveSeconds: 8 * H,
  ...o,
});

describe("月度の締め", () => {
  it("締めると勤怠を変えられず、理由を付けて解除してから締め直せる。経緯はすべて残る", () => {
    const p = open();
    expect(() => p.ensureOpen()).not.toThrow();
    p.close({ by: userId(), now: t(1) });
    expect(() => p.ensureOpen()).toThrow(ConflictError);
    expect(() => p.close({ by: userId(), now: t(2) })).toThrow(ConflictError);
    p.reopen({ by: userId(), reason: Reason.of("打刻の修正を反映するため"), now: t(3) });
    expect(p.isClosed).toBe(false);
    p.close({ by: userId(), now: t(4) });
    expect(p.closedSeq).toBe(3);
    expect(p.events.map((e) => e.kind.value)).toEqual(["close", "reopen", "close"]);
    expect(p.pullEvents().map((e) => e.type.value)).toEqual(["closing.close", "closing.reopen", "closing.close"]);
  });

  it("締めていない月度は解除できず、集計の写しも作れない", () => {
    const p = open();
    expect(() => p.reopen({ by: userId(), reason: Reason.of("x"), now: t(1) })).toThrow(ConflictError);
    expect(() =>
      ClosingSnapshot.take({
        period: p,
        employeeId: employeeId(),
        totals: AttendanceTotals.of(totals()),
        engineVersion: EngineVersion.of("0.3.0"),
      }),
    ).toThrow(ConflictError);
    p.close({ by: userId(), now: t(1) });
    const s = ClosingSnapshot.take({
      period: p,
      employeeId: employeeId(),
      totals: AttendanceTotals.of(totals()),
      engineVersion: EngineVersion.of("0.3.0"),
    });
    expect(s.closingSeq).toBe(1);
    expect(s.totals.get("overtimeSeconds").seconds).toBe(10 * H);
  });

  it("[再監査] 月次reportと給与用totalsが相違する締め写しを作成・復元しない", () => {
    const period = open();
    period.close({ by: userId(), now: t(1) });
    const report: CalculationResult = {
      period: { start: "2026-04-01", end: "2026-04-30" },
      workSystem: "fixed",
      days: [],
      totals: totals(),
      warnings: [],
      flex: null,
    };
    const input = {
      employeeId: employeeId(),
      totals: AttendanceTotals.of(totals({ workedSeconds: 161 * H, statutorySeconds: 151 * H })),
      engineVersion: EngineVersion.of("re-audit"),
      report,
    };
    expect(() => ClosingSnapshot.take({ period, ...input })).toThrow("closing_report_totals_mismatch");
    expect(() => ClosingSnapshot.reconstitute({ ...input, closingPeriodId: period.id, closingSeq: 1 })).toThrow(
      "closing_report_totals_mismatch",
    );
  });

  it("区分別の時間数は 0 以上の整数で、内訳は合計を超えない", () => {
    expect(() => AttendanceTotals.of(totals({ overtimeSeconds: -1 }))).toThrow(ValidationError);
    expect(() => AttendanceTotals.of(totals({ lateNightSeconds: 0.5 }))).toThrow(ValidationError);
    expect(() => AttendanceTotals.of(totals({ overtimeOver60hSeconds: 11 * H }))).toThrow(ValidationError);
    expect(() => AttendanceTotals.of(totals({ legalHolidaySeconds: 161 * H }))).toThrow(ValidationError);
  });

  it("出来事の列が崩れている(連番の飛び・締めの連続・理由の無い解除)行は、読み込みの時点で拒否する", () => {
    const p = open();
    const ev = (seq: number, kind: string, reason: string | null = null) => ({
      seq,
      kind: ClosingEventKind.of(kind),
      by: userId(),
      reason: reason === null ? null : Reason.of(reason),
      at: t(seq),
    });
    const base = { id: p.id, tenantId: p.tenantId, workplaceId: p.workplaceId, month: p.month, version: p.version };
    expect(() => ClosingPeriod.reconstitute({ ...base, events: [ev(2, "close")] })).toThrow(ValidationError);
    expect(() => ClosingPeriod.reconstitute({ ...base, events: [ev(1, "close"), ev(2, "close")] })).toThrow(
      ValidationError,
    );
    expect(() => ClosingPeriod.reconstitute({ ...base, events: [ev(1, "close"), ev(2, "reopen")] })).toThrow(
      ValidationError,
    );
    expect(() => ClosingPeriod.reconstitute({ ...base, events: [ev(1, "reopen", "x")] })).toThrow(ValidationError);
    expect(ClosingPeriod.reconstitute({ ...base, events: [ev(1, "close"), ev(2, "reopen", "x")] }).isClosed).toBe(
      false,
    );
  });
});
