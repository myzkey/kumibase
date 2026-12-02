import { describe, expect, it } from "vitest";

import { immutableCopy, RuleViolation, TimeRange } from "./index.ts";

describe("実労働を保持する整数秒区間", () => {
  it("境界で接する区間は重ならない", () => {
    expect(new TimeRange(1, 5).intersection(new TimeRange(5, 9))).toBe(null);
    expect(new TimeRange(1, 5).intersection(new TimeRange(4, 9))).toEqual(new TimeRange(4, 5));
    for (const value of [NaN, Infinity, 0.5]) expect(() => new TimeRange(value, 10)).toThrow(RuleViolation);
    expect(() => new TimeRange(10, 9)).toThrow(RuleViolation);
  });

  it("重複・隣接・範囲外の控除を二重に数えない", () => {
    const source = new TimeRange(0, 20);
    expect(
      source.exclude([
        new TimeRange(-1, 2),
        new TimeRange(1, 4),
        new TimeRange(7, 9),
        new TimeRange(9, 11),
        new TimeRange(18, 30),
      ]),
    ).toEqual([new TimeRange(4, 7), new TimeRange(11, 18)]);
    expect(source.seconds).toBe(20);
  });

  it("3000組の区間を、各1秒を列挙した集合差で検証する", () => {
    let random = 20261202;
    const draw = (max: number) => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return random % max;
    };
    for (let example = 0; example < 3000; example++) {
      const source = new TimeRange(0, 100);
      const cuts = Array.from({ length: draw(15) }, () => {
        const from = draw(150) - 25;
        return new TimeRange(from, from + draw(50));
      });
      const kept = source.exclude(cuts);
      const expected = Array.from({ length: 100 }, (_, second) => second).filter(
        (second) => !cuts.some((cut) => cut.start <= second && second < cut.end),
      );
      const actual = kept.flatMap((range) =>
        Array.from({ length: range.seconds }, (_, offset) => range.start + offset),
      );
      expect(actual).toEqual(expected);
      expect(new Set(actual).size).toBe(actual.length);
    }
  });

  it("任意順の分割点・重複・端点で時間数を失わない", () => {
    expect(new TimeRange(0, 10).splitAt([8, 2, 2, 0, 10, -1, 12])).toEqual([
      new TimeRange(0, 2),
      new TimeRange(2, 8),
      new TimeRange(8, 10),
    ]);
    for (const value of [NaN, Infinity, 0.5])
      expect(() => new TimeRange(0, 10).splitAt([value])).toThrow(RuleViolation);
  });

  it("記録の写しを深く凍結し、循環や可変コンテナを受け付けない", () => {
    const original = { conditions: { days: [1, 2] } };
    const copy = immutableCopy(original);
    original.conditions.days.push(3);
    expect(copy.conditions.days).toEqual([1, 2]);
    expect(() => copy.conditions.days.push(4)).toThrow(TypeError);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => immutableCopy(cyclic)).toThrow(RuleViolation);
    expect(() => immutableCopy(new Map())).toThrow(RuleViolation);
  });
});
