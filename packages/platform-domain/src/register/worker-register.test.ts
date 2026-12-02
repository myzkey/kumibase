import { describe, expect, it } from "vitest";

import { EmploymentHistory } from "../employment/employment.ts";
import { PersonnelRecord } from "../personnel/personnel-record.ts";
import { StatutoryPersonnelDetails } from "../personnel/statutory-personnel.ts";
import {
  EmploymentType,
  Gender,
  JobTitle,
  PersonName,
  PostalAddress,
  RetireReason,
  WorkplaceId,
} from "../shared/values.ts";
import { newEmployee, date, time } from "../test-helpers.ts";
import { WorkerRegisterEntry } from "./worker-register.ts";
const fixture = () => {
  const e = newEmployee(),
    p = PersonnelRecord.create({ employeeId: e.id, tenantId: e.tenantId, now: time(1) });
  const terms = {
    workplaceId: WorkplaceId.of(crypto.randomUUID()),
    departmentId: null,
    jobTitle: JobTitle.of("開発"),
    employmentType: EmploymentType.of("regular"),
  };
  const h = EmploymentHistory.start({
    employeeId: e.id,
    tenantId: e.tenantId,
    hireDate: e.hireDate,
    terms,
    now: time(1),
  });
  return { e, p, h, terms };
};
describe("労働者名簿", () => {
  it("記載不足を推測せず検出し、揃った値で名簿を作る", () => {
    const { e, p, h } = fixture();
    const incomplete = WorkerRegisterEntry.capture(e, p, h, date("2026-05-01"));
    expect(incomplete.missingFields).toEqual(["birthDate", "gender", "address", "careerHistory", "workDescription"]);
    expect(() => incomplete.requireComplete()).toThrow(/worker_register_incomplete/);
    p.update(
      {
        birthDate: date("1990-01-01"),
        gender: Gender.of("unspecified"),
        address: PostalAddress.of("東京都"),
        statutoryDetails: StatutoryPersonnelDetails.of({
          careerHistory: "2026年入社",
          workDescription: "ソフトウェア開発",
          deathDate: null,
          deathCause: null,
        }),
      },
      time(2),
    );
    expect(() => WorkerRegisterEntry.capture(e, p, h, date("2026-05-01")).requireComplete()).not.toThrow();
  });
  it("30人未満の業務種類省略と死亡記録を、職位から推測せず区別する", () => {
    const { e, p, h } = fixture();
    p.update(
      {
        statutoryDetails: StatutoryPersonnelDetails.of({
          careerHistory: "経歴",
          workDescription: null,
          deathDate: null,
          deathCause: null,
        }),
      },
      time(2),
    );
    expect(WorkerRegisterEntry.capture(e, p, h, date("2026-06-01"), 29).missingFields).not.toContain("workDescription");
    expect(WorkerRegisterEntry.capture(e, p, h, date("2026-06-01"), 30).missingFields).toContain("workDescription");
    expect(() =>
      StatutoryPersonnelDetails.of({
        careerHistory: null,
        workDescription: null,
        deathDate: "2026-05-01",
        deathCause: null,
      }),
    ).toThrow(/death_details_incomplete/);
    p.update(
      {
        statutoryDetails: StatutoryPersonnelDetails.of({
          careerHistory: "経歴",
          workDescription: "開発",
          deathDate: "2026-07-01",
          deathCause: "記録された原因",
        }),
      },
      time(3),
    );
    expect(() => WorkerRegisterEntry.capture(e, p, h, date("2026-06-01"))).toThrow(
      /register_death_date_outside_period/,
    );
    p.anonymize(time(4));
    expect(p.statutoryDetails).toBeNull();
  });
  it("作成時点までの履歴だけを含め、その後の集約の変更に影響されない", () => {
    const { e, p, h, terms } = fixture();
    h.change(date("2026-10-01"), { ...terms, jobTitle: JobTitle.of("営業") }, time(2));
    const r = WorkerRegisterEntry.capture(e, p, h, date("2026-06-01"));
    e.rename(PersonName.of("変更後"), null, time(3));
    p.update({ address: PostalAddress.of("大阪府") }, time(3));
    expect(r.name.value).toBe("山田太郎");
    expect(r.address).toBeNull();
    expect(r.history.map((x) => x.value.jobTitle?.value)).toEqual(["開発"]);
    expect(Object.isFrozen(r.history)).toBe(true);
  });
  it("別の従業員・匿名化済み・入社前を拒否し、退職理由の不足を検出する", () => {
    const { e, p, h } = fixture();
    expect(() => WorkerRegisterEntry.capture(newEmployee(), p, h, date("2026-06-01"))).toThrow(
      /register_subject_mismatch/,
    );
    expect(() => WorkerRegisterEntry.capture(e, p, h, date("2026-03-31"))).toThrow(/register_before_hire/);
    e.retire(date("2026-06-01"), time(2));
    expect(WorkerRegisterEntry.capture(e, p, h, date("2026-06-01")).missingFields).toContain("retireReason");
    p.update({ retireReason: RetireReason.of("自己都合") }, time(3));
    expect(WorkerRegisterEntry.capture(e, p, h, date("2026-06-01")).missingFields).not.toContain("retireReason");
    p.anonymize(time(4));
    expect(() => WorkerRegisterEntry.capture(e, p, h, date("2033-06-01"))).toThrow(/register_anonymized/);
  });
});
