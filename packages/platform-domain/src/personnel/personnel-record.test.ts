import { describe, expect, it } from "vitest";

import { ValidationError } from "../shared/errors.ts";
import {
  CalendarDate,
  EmployeeId,
  Gender,
  PostalAddress,
  RetireReason,
  TenantId,
  Timestamp,
  Version,
} from "../shared/values.ts";
import { PersonnelRecord } from "./personnel-record.ts";

const create = () =>
  PersonnelRecord.create({
    employeeId: EmployeeId.of(crypto.randomUUID()),
    tenantId: TenantId.of(crypto.randomUUID()),
    now: Timestamp.of(100),
  });

describe("労働者名簿の個人情報", () => {
  it("渡した項目だけを変え、イベントには項目の名前だけを入れる(値は入れない)", () => {
    const r = create();
    r.update(
      { birthDate: CalendarDate.of("1990-01-31"), address: PostalAddress.of("東京都千代田区1-1") },
      Timestamp.of(200),
    );
    r.update({ gender: Gender.of("unspecified") }, Timestamp.of(300));
    expect(r.birthDate?.value).toBe("1990-01-31");
    expect(r.gender?.value).toBe("unspecified");
    const [first] = r.pullEvents();
    expect(first?.data.value).toEqual({ fields: ["birthDate", "address"] });
    expect(JSON.stringify(first)).not.toContain("千代田");
  });

  it("同じ値への変更はイベントを出さず、null で項目を消せる", () => {
    const r = create();
    r.update({ address: PostalAddress.of("大阪府") }, Timestamp.of(200));
    r.pullEvents();
    r.update({ address: PostalAddress.of("大阪府") }, Timestamp.of(300));
    expect(r.pullEvents()).toHaveLength(0);
    r.update({ address: null }, Timestamp.of(400));
    expect(r.address).toBeNull();
  });

  it("匿名化するとすべての項目が消え、その後は変えられない。匿名化は一度だけ", () => {
    const r = create();
    r.update({ retireReason: RetireReason.of("自己都合") }, Timestamp.of(200));
    r.anonymize(Timestamp.of(300));
    expect([r.birthDate, r.gender, r.address, r.retireReason]).toEqual([null, null, null, null]);
    expect(() => r.update({ gender: Gender.of("female") }, Timestamp.of(400))).toThrow(ValidationError);
    expect(() => r.anonymize(Timestamp.of(400))).toThrow(ValidationError);
  });

  it("匿名化済みなのに項目が残っている行は、読み込みの時点で拒否する", () => {
    expect(() =>
      PersonnelRecord.reconstitute({
        employeeId: EmployeeId.of(crypto.randomUUID()),
        tenantId: TenantId.of(crypto.randomUUID()),
        birthDate: null,
        gender: null,
        address: PostalAddress.of("残っている住所"),
        retireReason: null,
        anonymizedAt: Timestamp.of(1),
        version: Version.initial(),
        updatedAt: Timestamp.of(1),
      }),
    ).toThrow(ValidationError);
  });

  it("住所は 300 文字、退職の事由は 200 文字まで", () => {
    expect(PostalAddress.of("あ".repeat(300)).value).toHaveLength(300);
    expect(() => PostalAddress.of("あ".repeat(301))).toThrow(ValidationError);
    expect(() => RetireReason.of("あ".repeat(201))).toThrow(ValidationError);
    expect(() => Gender.of("other")).toThrow(ValidationError);
  });
});
