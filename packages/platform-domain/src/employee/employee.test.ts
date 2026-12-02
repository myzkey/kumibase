import { describe, expect, it } from "vitest";

import { ValidationError } from "../shared/errors.ts";
import {
  CalendarDate,
  EmployeeCode,
  EmployeeId,
  PersonName,
  PersonNameKana,
  TenantId,
  Timestamp,
} from "../shared/values.ts";
import { Employee } from "./employee.ts";

const register = () =>
  Employee.register({
    id: EmployeeId.of(crypto.randomUUID()),
    tenantId: TenantId.of(crypto.randomUUID()),
    code: EmployeeCode.of("0001"),
    name: PersonName.of("山田 太郎"),
    nameKana: PersonNameKana.of("ヤマダ タロウ"),
    hireDate: CalendarDate.of("2026-04-01"),
    now: Timestamp.of(100),
  });

describe("従業員", () => {
  it("登録すると版1で、登録のイベントを発行する(イベントに氏名を入れない)", () => {
    const e = register();
    expect(e.version.value).toBe(1);
    const events = e.pullEvents();
    expect(events.map((x) => x.type.value)).toEqual(["employee.register"]);
    expect(JSON.stringify(events)).not.toContain("山田");
    expect(e.pullEvents()).toEqual([]);
  });

  it("同じ氏名への変更はイベントを発行しない", () => {
    const e = register();
    e.pullEvents();
    e.rename(PersonName.of("山田 太郎"), PersonNameKana.of("ヤマダ タロウ"), Timestamp.of(200));
    expect(e.pullEvents()).toEqual([]);
    e.rename(PersonName.of("山田 花子"), null, Timestamp.of(200));
    expect(e.pullEvents().map((x) => x.type.value)).toEqual(["employee.rename"]);
    expect(e.name.value).toBe("山田 花子");
    expect(e.updatedAt.value).toBe(200);
  });

  it("退職日は入社日より前にできない(同じ日は可)", () => {
    const e = register();
    expect(() => e.retire(CalendarDate.of("2026-03-31"), Timestamp.of(300))).toThrow(ValidationError);
    e.retire(CalendarDate.of("2026-04-01"), Timestamp.of(300));
    expect(e.retireDate?.value).toBe("2026-04-01");
  });
});
