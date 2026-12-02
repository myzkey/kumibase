import { CalendarDate as DateValue, EffectiveHistory } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { correctFutureHistory } from "./future-history.ts";
const date = (value: string) => DateValue.of(value);
const history = () =>
  EffectiveHistory.of([
    { effectiveFrom: date("2026-04-01"), value: "original" },
    { effectiveFrom: date("2026-06-01"), value: "planned" },
    { effectiveFrom: date("2026-08-01"), value: "later" },
  ]);
describe("未発効版の訂正projection", () => {
  it("同日だけを差替え、過去・後続・入力履歴を保持する", () => {
    const original = history();
    const result = correctFutureHistory(original, date("2026-06-01"), date("2026-05-31"), "corrected");
    expect(result.entries.map((e) => e.value)).toEqual(["original", "corrected", "later"]);
    expect(result.on(date("2026-05-31"))).toBe("original");
    expect(original.entries.map((e) => e.value)).toEqual(["original", "planned", "later"]);
  });
  it("取消はその版のみを外し、直前版が次の版まで引き継がれる", () => {
    const original = history();
    const result = correctFutureHistory(original, date("2026-06-01"), date("2026-05-31"), null);
    expect(result.entries.map((e) => e.value)).toEqual(["original", "later"]);
    expect(result.on(date("2026-07-31"))).toBe("original");
    expect(result.on(date("2026-08-01"))).toBe("later");
    expect(result.append(date("2026-09-01"), "new").latest.value).toBe("new");
  });
  it("開始当日/過去、対象不存在、初回版の取消を拒否する", () => {
    expect(() => correctFutureHistory(history(), date("2026-06-01"), date("2026-06-01"), "late")).toThrow(
      /revision_must_be_future/,
    );
    expect(() => correctFutureHistory(history(), date("2026-06-01"), date("2026-07-01"), null)).toThrow(
      /revision_must_be_future/,
    );
    expect(() => correctFutureHistory(history(), date("2026-07-01"), date("2026-05-01"), "missing")).toThrow(
      /version_not_found/,
    );
    expect(() => correctFutureHistory(history(), date("2026-04-01"), date("2026-03-01"), null)).toThrow(
      /initial_setting_cancel/,
    );
    expect(() =>
      correctFutureHistory(
        EffectiveHistory.start(date("2026-04-01"), "only"),
        date("2026-04-01"),
        date("2026-03-01"),
        null,
      ),
    ).toThrow(/initial_setting_cancel/);
  });
});
