import { describe, expect, it } from "vitest";

import { ValidationError } from "./errors.ts";
import { EffectiveHistory } from "./history.ts";
import { CalendarDate, LIMITS } from "./values.ts";

const d = (v: string) => CalendarDate.of(v);

describe("版の履歴", () => {
  const h = EffectiveHistory.start(d("2026-04-01"), "A").append(d("2026-10-01"), "B");

  it("ある日の値は、その日以前で最新の版。最初の版より前は null", () => {
    expect(h.on(d("2026-03-31"))).toBeNull();
    expect(h.on(d("2026-04-01"))).toBe("A");
    expect(h.on(d("2026-09-30"))).toBe("A");
    expect(h.on(d("2026-10-01"))).toBe("B");
    expect(h.on(d("2099-01-01"))).toBe("B");
  });

  it("追加できるのは最後の版より後の日だけ(過去の日の値を変えない)", () => {
    expect(() => h.append(d("2026-10-01"), "C")).toThrow(ValidationError);
    expect(() => h.append(d("2026-05-01"), "C")).toThrow(ValidationError);
    expect(h.append(d("2026-10-02"), "C").latest.value).toBe("C");
    // 元の履歴は変わらない(不変)
    expect(h.entries).toHaveLength(2);
  });

  it("永続化された版から作り直すときは並べ直し、空・同じ日の重複・件数の超過を拒否する", () => {
    const r = EffectiveHistory.of([
      { effectiveFrom: d("2026-10-01"), value: "B" },
      { effectiveFrom: d("2026-04-01"), value: "A" },
    ]);
    expect(r.first.value).toBe("A");
    expect(() => EffectiveHistory.of([])).toThrow(ValidationError);
    expect(() =>
      EffectiveHistory.of([
        { effectiveFrom: d("2026-04-01"), value: "A" },
        { effectiveFrom: d("2026-04-01"), value: "B" },
      ]),
    ).toThrow(ValidationError);
    const many = Array.from({ length: LIMITS.historyEntries.max + 1 }, (_, i) => ({
      effectiveFrom: d("2000-01-01").plusDays(i),
      value: i,
    }));
    expect(() => EffectiveHistory.of(many)).toThrow(ValidationError);
    expect(EffectiveHistory.of(many.slice(0, -1)).entries).toHaveLength(LIMITS.historyEntries.max);
  });
});
