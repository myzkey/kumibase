import { describe, expect, it } from "vitest";

import {
  addDays,
  atLocalTime,
  eachDate,
  localDateOf,
  overlapWithAll,
  startOfLocalDay,
  subtractIntervals,
  totalLength,
  type Interval,
} from "./index.ts";

const randomFrom = (initial: number) => {
  let seed = initial;
  return (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
};
const includesSecond = (spans: readonly Interval[], second: number) =>
  spans.some((span) => span.start <= second && second < span.end);
const freezeSpans = (spans: Interval[]): readonly Interval[] => Object.freeze(spans.map((span) => Object.freeze(span)));

/**
 * 成立条件: 整数秒の半開区間。元区間は互いに非重複（隣接・空区間可）。
 * 控除区間は重複・任意順・元区間外を許す。逆向き/空の控除は無視する契約。
 * totalLengthはunionではないので、重複する元区間の加法性は主張しない。
 */
describe("整数秒の区間に関する恒久不変条件", () => {
  it("[AT-005] 固定seed1000例を秒ごとの集合差で検証し、量・境界・決定性・原本を保持する", () => {
    const next = randomFrom(20261201);
    for (let index = 0; index < 1000; index++) {
      let cursor = next(10) - 25;
      const source = freezeSpans(
        Array.from({ length: 1 + next(4) }, () => {
          const start = cursor + next(4),
            end = start + next(10);
          cursor = end;
          return { start, end };
        }),
      );
      const cuts = freezeSpans(Array.from({ length: next(7) }, () => ({ start: next(80) - 40, end: next(80) - 40 })));
      const before = JSON.stringify({ source, cuts });
      const validCuts = cuts.filter((span) => span.end > span.start);
      const sourceSeconds = Array.from({ length: 120 }, (_, i) => i - 50).filter((second) =>
        includesSecond(source, second),
      );
      // 秒集合への所属を全列挙するoracle。製品の区間分割・重複計算関数を期待値に使わない。
      const expected = sourceSeconds.filter((second) => !includesSecond(validCuts, second));
      const actual = subtractIntervals(source, cuts);
      expect(totalLength(actual)).toBe(expected.length);
      expect(totalLength(actual) + sourceSeconds.filter((second) => includesSecond(validCuts, second)).length).toBe(
        sourceSeconds.length,
      );
      expect(actual.every((span, i) => span.end > span.start && (i === 0 || actual[i - 1]!.end <= span.start))).toBe(
        true,
      );
      for (const second of Array.from({ length: 120 }, (_, i) => i - 50)) {
        expect(includesSecond(actual, second)).toBe(expected.includes(second));
      }
      expect(subtractIntervals(actual, cuts)).toEqual(actual);
      expect(subtractIntervals(source.toReversed(), cuts.toReversed())).toEqual(actual);
      expect(subtractIntervals(source, [...cuts, ...cuts])).toEqual(actual);
      const split = next(100) - 40;
      expect(
        overlapWithAll(actual, { start: -50, end: split }) + overlapWithAll(actual, { start: split, end: 70 }),
      ).toBe(expected.length);
      expect(JSON.stringify({ source, cuts })).toBe(before);
    }
  });

  it("半開区間は境界の秒を一度だけ数え、隣接区間を分割しても量を失わない", () => {
    const base = [{ start: 0, end: 3 }];
    expect(subtractIntervals(base, [{ start: 3, end: 4 }])).toEqual(base);
    expect(subtractIntervals(base, [{ start: -1, end: 0 }])).toEqual(base);
    expect(subtractIntervals(base, [{ start: 1, end: 2 }])).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ]);
    for (const split of [0, 1, 2, 3]) {
      expect(
        totalLength([
          { start: 0, end: split },
          { start: split, end: 3 },
        ]),
      ).toBe(3);
    }
  });
});

describe("暦境界と固定オフセットの不変条件", () => {
  it("[AT-010] 年末・うるう日の暦を飛ばさず、連続する各日を一度だけ列挙する", () => {
    expect(eachDate("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eachDate("2028-02-28", "2028-03-02")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02"]);
    expect(eachDate("2027-02-28", "2027-03-01")).toEqual(["2027-02-28", "2027-03-01"]);
    for (const [date, next] of [
      ["2026-12-31", "2027-01-01"],
      ["2028-02-28", "2028-02-29"],
      ["2028-02-29", "2028-03-01"],
    ] as const) {
      expect(addDays(date, 1)).toBe(next);
      expect(addDays(next, -1)).toBe(date);
      expect(startOfLocalDay(next, 9 * 3600) - startOfLocalDay(date, 9 * 3600)).toBe(86400);
    }
  });

  it("固定オフセットでは0時直前/直後と翌日への変換を秒単位で往復する（夏時間は対象外）", () => {
    for (const offset of [-12 * 3600, 0, 5 * 3600 + 45 * 60, 9 * 3600, 14 * 3600]) {
      const midnight = startOfLocalDay("2028-02-29", offset);
      expect(localDateOf(midnight - 1, offset)).toBe("2028-02-28");
      expect(localDateOf(midnight, offset)).toBe("2028-02-29");
      expect(localDateOf(atLocalTime("2028-02-29", 86399, offset), offset)).toBe("2028-02-29");
      expect(localDateOf(atLocalTime("2028-02-29", 86400, offset), offset)).toBe("2028-03-01");
      expect(atLocalTime("2028-02-29", 86400, offset)).toBe(startOfLocalDay("2028-03-01", offset));
    }
    // 独立した絶対時刻の手計算: JST 2/29 00:00 = UTC 2/28 15:00。
    expect(new Date(startOfLocalDay("2028-02-29", 9 * 3600) * 1000).toISOString()).toBe("2028-02-28T15:00:00.000Z");
  });
});
