import { expect, it } from "vitest";

import { duration, nextPeriod, shiftMonth, timeAmountPattern, timeSeconds } from "./format.ts";
it("秒・端数を落とさず、24時間を超える集計時間も表示する", () => {
  expect(duration(90061)).toBe("25:01:01");
  expect(duration(0.5)).toBe("0:00:00.5");
});
it("締め日と年をまたいだ次の適用開始日を案内する", () => {
  expect(nextPeriod("2026-12-01", 0)).toBe("2027-01-01");
  expect(nextPeriod("2026-12-20", 20)).toBe("2026-12-21");
  expect(nextPeriod("2026-12-21", 20)).toBe("2027-01-21");
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
});

it("経過時間はAM/PMを使わず、秒と24時間の境界を検証する", () => {
  const pattern = new RegExp(`^(?:${timeAmountPattern})$`, "u");
  for (const [input, seconds] of [
    ["0:00", 0],
    ["01:02:03", 3723],
    ["3:30", 12600],
    ["24:00:00", 86400],
  ] as const) {
    expect(pattern.test(input), input).toBe(true);
    expect(timeSeconds(input), input).toBe(seconds);
  }
  for (const input of ["1:60:00", "24:00:01", "25:00", "01:00 AM", "1.5", "1:2:3", "-1:00"])
    expect(pattern.test(input), input).toBe(false);
});
