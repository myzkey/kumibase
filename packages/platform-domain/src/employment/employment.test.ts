import { describe, expect, it } from "vitest";

import { ValidationError } from "../shared/errors.ts";
import {
  CalendarDate,
  DepartmentId,
  EmployeeId,
  EmploymentType,
  JobTitle,
  TenantId,
  Timestamp,
  WorkplaceId,
} from "../shared/values.ts";
import { EmploymentHistory, type EmploymentTerms } from "./employment.ts";

const d = (v: string) => CalendarDate.of(v);
const terms = (type: string, title: string | null = null): EmploymentTerms => ({
  workplaceId: WorkplaceId.of(crypto.randomUUID()),
  departmentId: DepartmentId.of(crypto.randomUUID()),
  jobTitle: title === null ? null : JobTitle.of(title),
  employmentType: EmploymentType.of(type),
});

describe("雇用条件の履歴", () => {
  it("入社日から始まり、変更は後の日付の版として積む。過去の日の条件は変わらない", () => {
    const h = EmploymentHistory.start({
      employeeId: EmployeeId.of(crypto.randomUUID()),
      tenantId: TenantId.of(crypto.randomUUID()),
      hireDate: d("2026-04-01"),
      terms: terms("fixed_term"),
      now: Timestamp.of(100),
    });
    h.change(d("2027-04-01"), terms("regular", "主任"), Timestamp.of(200));
    expect(h.termsOn(d("2026-03-31"))).toBeNull();
    expect(h.termsOn(d("2027-03-31"))?.employmentType.value).toBe("fixed_term");
    expect(h.termsOn(d("2027-04-01"))?.jobTitle?.value).toBe("主任");
    expect(() => h.change(d("2027-01-01"), terms("part_time"), Timestamp.of(300))).toThrow(ValidationError);
    expect(h.pullEvents().map((e) => e.type.value)).toEqual(["employment.change", "employment.change"]);
  });

  it("退職日より後に始まる版があれば、退職の手続きで気づける", () => {
    const h = EmploymentHistory.start({
      employeeId: EmployeeId.of(crypto.randomUUID()),
      tenantId: TenantId.of(crypto.randomUUID()),
      hireDate: d("2026-04-01"),
      terms: terms("regular"),
      now: Timestamp.of(100),
    });
    h.change(d("2027-04-01"), terms("regular"), Timestamp.of(200));
    expect(() => h.ensureNoChangeAfter(d("2027-03-31"))).toThrow(ValidationError);
    expect(() => h.ensureNoChangeAfter(d("2027-04-01"))).not.toThrow();
  });

  it("雇用形態・職名の値", () => {
    expect(() => EmploymentType.of("contractor")).toThrow(ValidationError);
    expect(() => JobTitle.of("x".repeat(101))).toThrow(ValidationError);
  });
});
