import { describe, expect, it } from "vitest";

import { newEmployee, date, time, newTenant } from "../test-helpers.ts";
import { RecordRetentionPolicy, RetainedRecord, RetentionYears, RetirementAnonymization } from "./record-retention.ts";
const policy = RecordRetentionPolicy.of(RetentionYears.of(5), RetentionYears.of(5));
const employee = () => {
  const e = newEmployee();
  e.retire(date("2026-04-30"), time(2));
  return e;
};
const records = (e = employee()) => [
  RetainedRecord.workerRegister(e),
  RetainedRecord.important("attendance", e, date("2026-05-01"), date("2026-05-25")),
  RetainedRecord.important("requests", e, date("2026-04-30"), null),
  RetainedRecord.important("leave", e, date("2026-04-30"), null),
];
describe("保存期間と退職者の匿名化", () => {
  it("法域の最低年数未満を拒否し、延長と閏日の応当日を扱う", () => {
    expect(() => RecordRetentionPolicy.of(RetentionYears.of(3), RetentionYears.of(5))).toThrow(
      /retention_below_minimum/,
    );
    expect(policy.erasableOn(date("2024-02-29")).value).toBe("2029-03-01");
    expect(
      RecordRetentionPolicy.of(RetentionYears.of(7), RetentionYears.of(5)).erasableOn(date("2026-04-30")).value,
    ).toBe("2033-05-01");
  });
  it("退職日だけで判定せず、最後の記入日より遅い支払期日を優先する", () => {
    const e = employee();
    expect(() =>
      RetirementAnonymization.authorize({ employee: e, records: records(e), policy, on: date("2031-05-25") }),
    ).toThrow(/retention_not_elapsed/);
    const proof = RetirementAnonymization.authorize({
      employee: e,
      records: records(e),
      policy,
      on: date("2031-05-26"),
    });
    expect(proof.permittedOn.value).toBe("2031-05-26");
    expect(() => proof.requireSubject(newTenant(), e.id)).toThrow(/anonymization_subject_mismatch/);
    expect(() => proof.requireSubject(e.tenantId, e.id)).not.toThrow();
    expect(() =>
      RetirementAnonymization.authorize({
        employee: e,
        records: records(e),
        policy,
        on: date("2032-01-01"),
        legalHold: true,
      }),
    ).toThrow(/retention_legal_hold/);
    const annual = RetainedRecord.annualLeave(e, date("2027-03-31"), date("2027-04-25"));
    expect(annual.origin.value).toBe("2027-04-25");
  });
  it("在職者、未来の退職、欠けた棚卸し、重複区分、違う退職日を拒否する", () => {
    const e = employee();
    expect(() =>
      RetirementAnonymization.authorize({
        employee: newEmployee(),
        records: records(e),
        policy,
        on: date("2032-01-01"),
      }),
    ).toThrow(/employee_not_retired/);
    expect(() =>
      RetirementAnonymization.authorize({ employee: e, records: records(e), policy, on: date("2026-04-29") }),
    ).toThrow(/employee_not_retired/);
    expect(() =>
      RetirementAnonymization.authorize({
        employee: e,
        records: records(e).slice(1),
        policy,
        on: date("2032-01-01"),
      }),
    ).toThrow(/retention_inventory_incomplete/);
    expect(() =>
      RetirementAnonymization.authorize({
        employee: e,
        records: [...records(e), records(e)[0]!],
        policy,
        on: date("2032-01-01"),
      }),
    ).toThrow(/retention_inventory_incomplete/);
    expect(() =>
      RetirementAnonymization.authorize({
        employee: e,
        records: [RetainedRecord.workerRegister(employee()), ...records(e).slice(1)],
        policy,
        on: date("2032-01-01"),
      }),
    ).toThrow(/retention_subject_mismatch/);
  });
});
