import { describe, expect, it } from "vitest";

import { ValidationError } from "../shared/errors.ts";
import { TenantId, Timestamp, TimeZone, WorkplaceId, WorkplaceName } from "../shared/values.ts";
import { Workplace } from "./workplace.ts";

const create = () =>
  Workplace.create({
    id: WorkplaceId.of(crypto.randomUUID()),
    tenantId: TenantId.of(crypto.randomUUID()),
    name: WorkplaceName.of("本社"),
    specialMeasure: false,
    timeZone: TimeZone.tokyo(),
    now: Timestamp.of(100),
  });

describe("事業場", () => {
  it("作成・変更のたびにイベントを出し、値が変わらない変更はイベントを出さない", () => {
    const w = create();
    w.rename(WorkplaceName.of("本社"), Timestamp.of(200));
    w.setSpecialMeasure(false, Timestamp.of(200));
    w.changeTimeZone(TimeZone.of("Asia/Tokyo"), Timestamp.of(200));
    expect(w.pullEvents().map((e) => e.type.value)).toEqual(["workplace.create"]);

    w.rename(WorkplaceName.of("大阪支店"), Timestamp.of(300));
    w.setSpecialMeasure(true, Timestamp.of(300));
    expect(w.specialMeasure).toBe(true);
    expect(w.updatedAt.value).toBe(300);
    expect(w.pullEvents().map((e) => e.type.value)).toEqual(["workplace.update", "workplace.update"]);
  });

  it("タイムゾーンは実行環境が知っている IANA の名前だけ", () => {
    expect(TimeZone.of(" America/New_York ").value).toBe("America/New_York");
    for (const bad of ["", "Asia/Nowhere", "JST+9", "../etc", "Asia/ Tokyo"])
      expect(() => TimeZone.of(bad), bad).toThrow(ValidationError);
    expect(() => TimeZone.of(`A/${"b".repeat(63)}`)).toThrow(ValidationError);
  });
});
