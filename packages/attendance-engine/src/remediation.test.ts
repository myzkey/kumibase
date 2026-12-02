import { HOUR } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { calculateFlexMonth } from "./flex.ts";
import type { FlexMonthSummary } from "./types.ts";

const common = {
  frameBasis: "statutory" as const,
  scheduledWorkdays: 0,
  weeklyLimit: 40 * HOUR,
  dailyLimit: 8 * HOUR,
  multiMonthWeeklyAverageLimit: 50 * HOUR,
  leaveSeconds: 0,
  lastDate: "2026-06-30",
};

describe("複月清算の正確な法定枠", () => {
  it("[LL-6.3] [AT-014] [CAL-003] 31+30日の清算を月別丸めの和にせず、総61日の有理数で照合する", () => {
    const first = calculateFlexMonth({
      ...common,
      settlement: { months: 2, index: 0, prior: [] },
      calendarDays: 31,
      actualSeconds: 630000,
    });
    const last = calculateFlexMonth({
      ...common,
      settlement: { months: 2, index: 1, prior: [first.result.summary] },
      calendarDays: 30,
      actualSeconds: 624857,
    });
    // 61 * 40 * 3600 / 7 = 1,254,857 + 1/7秒。整数秒の実働は枠内。
    expect(first.result.legalFrameSeconds + last.result.legalFrameSeconds).toBe(1254857);
    expect(first.overtimeSeconds + last.overtimeSeconds).toBe(0);
    expect(last.result.withinStatutoryExcessSeconds).toBe(0);
    expect(last.result.shortageSeconds).toBe(0);
  });

  it("[LL-6.3] [CAL-003] 28〜31日を2〜3月組み合わせても秒を失わず、分割した枠の和が全体と一致する", () => {
    const cases: number[][] = [];
    for (const a of [28, 29, 30, 31])
      for (const b of [28, 29, 30, 31]) {
        cases.push([a, b]);
        for (const c of [28, 29, 30, 31]) cases.push([a, b, c]);
      }
    for (const lengths of cases) {
      const prior: FlexMonthSummary[] = [];
      let days = 0;
      for (const [index, calendarDays] of lengths.entries()) {
        const beforeFrame = Math.floor((days * 40 * HOUR) / 7);
        days += calendarDays;
        const actualSeconds = Math.floor((days * 40 * HOUR) / 7) - beforeFrame;
        const current = calculateFlexMonth({
          ...common,
          settlement: { months: lengths.length, index, prior: [...prior] },
          calendarDays,
          actualSeconds,
        });
        expect(current.overtimeSeconds).toBe(0);
        expect(current.result.shortageSeconds).toBe(0);
        expect(current.result.withinStatutoryExcessSeconds).toBe(0);
        prior.push(current.result.summary);
      }
      expect(prior.reduce((sum, m) => sum + m.legalFrameSeconds, 0)).toBe(Math.floor((days * 40 * HOUR) / 7));
    }
  });

  it("[CAL-003] 過去の丸め済み枠しかない場合は端数を推測せず再計算を要求する", () => {
    const prior = {
      actualSeconds: 0,
      leaveSeconds: 0,
      legalFrameSeconds: 637714,
      contractSeconds: 637714,
      overtimeSeconds: 0,
    };
    expect(() =>
      calculateFlexMonth({
        ...common,
        settlement: { months: 2, index: 1, prior: [prior] },
        calendarDays: 30,
        actualSeconds: 0,
      }),
    ).toThrow("exact flex frame history is required");
  });
});
