import type { FlexResult } from "@kumibase/attendance-engine";
import { describe, expect, it } from "vitest";

import { FlexClosingSummary } from "./flex-closing-summary.ts";
const value = (): FlexResult => ({
  actualSeconds: 100,
  leaveSeconds: 10,
  legalFrameSeconds: 120,
  contractSeconds: 110,
  monthlyAverageFrameSeconds: 140,
  withinStatutoryExcessSeconds: 0,
  shortageSeconds: 0,
  settlementClosed: false,
  settlementContractSeconds: 330,
  summary: { actualSeconds: 100, leaveSeconds: 10, legalFrameSeconds: 120, contractSeconds: 110, overtimeSeconds: 0 },
});
describe("フレックスの締め集計", () => {
  it("法定枠・所定・休暇・清算期間の枠と月の集計を損失なく固定する", () => {
    const original = value(),
      snapshot = FlexClosingSummary.of(original);
    expect(snapshot.toJSON()).toEqual(original);
    original.summary.actualSeconds = 999;
    expect(snapshot.summary.get("actualSeconds").seconds).toBe(100);
    snapshot.toJSON().summary.actualSeconds = 999;
    expect(snapshot.summary.get("actualSeconds").seconds).toBe(100);
  });
  it("期間途中の過不足確定・不足と超過の同時存在・月集計との食い違いを拒否する", () => {
    expect(() => FlexClosingSummary.of({ ...value(), shortageSeconds: 1 })).toThrow(/invalid_flex_settlement/);
    expect(() =>
      FlexClosingSummary.of({
        ...value(),
        settlementClosed: true,
        shortageSeconds: 1,
        withinStatutoryExcessSeconds: 1,
      }),
    ).toThrow(/invalid_flex_settlement/);
    expect(() => FlexClosingSummary.of({ ...value(), actualSeconds: 101 })).toThrow(/flex_summary_mismatch/);
    expect(() => FlexClosingSummary.of({ ...value(), contractSeconds: -1 })).toThrow(/duration/);
  });
});

it("[CAL-003] 端数を復元する分母7の分子を失わず保存し、入力や出力の変更から隔離する", () => {
  const original = { ...value(), summary: { ...value().summary, legalFrameNumerator: 842 } };
  const stored = FlexClosingSummary.of(original);
  expect(stored.toJSON().summary.legalFrameNumerator).toBe(842);
  original.summary.legalFrameNumerator = 999;
  stored.toJSON().summary.legalFrameNumerator = 1000;
  expect(stored.toJSON().summary.legalFrameNumerator).toBe(842);
  expect(() => FlexClosingSummary.of({ ...value(), summary: { ...value().summary, legalFrameNumerator: -1 } })).toThrow(
    "invalid_flex_frame_numerator",
  );
});
