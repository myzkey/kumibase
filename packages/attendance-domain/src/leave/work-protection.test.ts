import { describe, expect, it } from "vitest";

import { maternityPeriod, schoolStartsOn, workProtectionConditions } from "./work-protection.ts";
import type { MaternityConditions } from "./work-protection.ts";
const maternity = (): MaternityConditions => ({
  dueDate: "2026-04-10",
  birthDate: "2026-04-01",
  multipleBirths: false,
  prenatalStart: "2026-02-28",
  requestedOn: "2026-02-01",
  earlyReturnDate: null,
  medicalDate: null,
  medicalReference: null,
  dutiesReference: null,
  paid: false,
  contractTreatment: "exclude",
});
const conditions = () => ({ reference: "就業規則・申出書", restrictions: [], maternity: maternity() });
describe("individual protection and maternity boundaries", () => {
  it("uses inclusive prenatal 42/98 days and actual birth for 56 postpartum days", () => {
    const value = workProtectionConditions(conditions());
    expect(maternityPeriod(value.maternity!)).toEqual({
      start: "2026-02-28",
      end: "2026-05-27",
      provisional: false,
      earliestReturnDate: "2026-05-14",
      ordinaryReturnDate: "2026-05-28",
    });
    expect(() =>
      workProtectionConditions({ ...conditions(), maternity: { ...maternity(), prenatalStart: "2026-02-27" } }),
    ).toThrow(/invalid_work_protection/);
    expect(() =>
      workProtectionConditions({
        ...conditions(),
        maternity: { ...maternity(), multipleBirths: true, prenatalStart: "2026-01-03", requestedOn: "2026-01-01" },
      }),
    ).not.toThrow();
  });
  it("never permits early return on day42 or without a dated medical assessment and permitted duties", () => {
    const early = {
      ...maternity(),
      earlyReturnDate: "2026-05-14",
      medicalDate: "2026-05-13",
      medicalReference: "医師判断記録",
      dutiesReference: "医師が認めた対象業務",
    };
    expect(maternityPeriod(workProtectionConditions({ ...conditions(), maternity: early }).maternity!).end).toBe(
      "2026-05-13",
    );
    for (const changes of [
      { earlyReturnDate: "2026-05-13" },
      { medicalReference: null },
      { dutiesReference: null },
      { medicalDate: "2026-05-15" },
      { birthDate: null },
    ])
      expect(() => workProtectionConditions({ ...conditions(), maternity: { ...early, ...changes } })).toThrow(
        /invalid_work_protection/,
      );
  });
  it("handles the school-year boundary for April1 and April2 births", () => {
    expect(schoolStartsOn("2020-04-01")).toBe("2026-04-01");
    expect(schoolStartsOn("2020-04-02")).toBe("2027-04-01");
    const restriction = {
      kind: "overtime_24_150",
      basis: "childcare",
      start: "2026-04-01",
      end: "2027-03-31",
      requestedOn: "2026-03-01",
      reference: "請求・資格確認",
      childBirthDate: "2020-04-02",
      annualStart: "2026-04-01",
    };
    expect(() =>
      workProtectionConditions({ reference: "資料", maternity: null, restrictions: [restriction] }),
    ).not.toThrow();
    expect(() =>
      workProtectionConditions({
        reference: "資料",
        maternity: null,
        restrictions: [{ ...restriction, childBirthDate: "2020-04-01" }],
      }),
    ).toThrow(/invalid_work_protection/);
  });
  it("rejects future-after-start requests, invalid kinds and excessive request periods", () => {
    const r = {
      kind: "no_night_work",
      basis: "caregiving",
      start: "2026-04-01",
      end: "2026-09-30",
      requestedOn: "2026-03-01",
      reference: "介護確認",
      childBirthDate: null,
      annualStart: null,
    };
    for (const changes of [{ kind: "unknown" }, { end: "2026-10-01" }, { requestedOn: "2026-04-02" }])
      expect(() =>
        workProtectionConditions({ reference: "資料", maternity: null, restrictions: [{ ...r, ...changes }] }),
      ).toThrow(/invalid_work_protection/);
  });
});
