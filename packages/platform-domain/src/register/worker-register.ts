import type { Employee } from "../employee/employee.ts";
import type { EmploymentHistory, EmploymentTerms } from "../employment/employment.ts";
import type { PersonnelRecord } from "../personnel/personnel-record.ts";
import { ValidationError } from "../shared/errors.ts";
import type { HistoryEntry } from "../shared/history.ts";
import type {
  CalendarDate,
  EmployeeCode,
  EmployeeId,
  Gender,
  PersonName,
  PersonNameKana,
  PostalAddress,
  RetireReason,
  TenantId,
} from "../shared/values.ts";

/** 法定帳簿を作る時点の写し。元の集約を後から変更しても、この写しは変わらない。 */
export class WorkerRegisterEntry {
  private constructor(
    readonly tenantId: TenantId,
    readonly employeeId: EmployeeId,
    readonly code: EmployeeCode,
    readonly name: PersonName,
    readonly nameKana: PersonNameKana | null,
    readonly hireDate: CalendarDate,
    readonly retireDate: CalendarDate | null,
    readonly birthDate: CalendarDate | null,
    readonly gender: Gender | null,
    readonly address: PostalAddress | null,
    readonly retireReason: RetireReason | null,
    readonly history: readonly HistoryEntry<EmploymentTerms>[],
    readonly asOf: CalendarDate,
    readonly statutoryDetails: PersonnelRecord["statutoryDetails"],
    readonly workforceSize: number | null,
  ) {}
  static capture(
    employee: Employee,
    personnel: PersonnelRecord,
    employment: EmploymentHistory,
    asOf: CalendarDate,
    workforceSize: number | null = null,
  ): WorkerRegisterEntry {
    if (
      !employee.id.equals(personnel.employeeId) ||
      !employee.id.equals(employment.employeeId) ||
      !employee.tenantId.equals(personnel.tenantId) ||
      !employee.tenantId.equals(employment.tenantId)
    )
      throw new ValidationError("register_subject_mismatch");
    if (personnel.anonymizedAt) throw new ValidationError("register_anonymized");
    if (asOf.isBefore(employee.hireDate)) throw new ValidationError("register_before_hire");
    if (workforceSize !== null && (!Number.isInteger(workforceSize) || workforceSize < 1))
      throw new ValidationError("invalid_workforce_size");
    const deathDate = personnel.statutoryDetails?.value.deathDate;
    if (deathDate && (deathDate < employee.hireDate.value || deathDate > asOf.value))
      throw new ValidationError("register_death_date_outside_period");
    if (!employment.history.first.effectiveFrom.equals(employee.hireDate))
      throw new ValidationError("register_employment_start_mismatch");
    return new WorkerRegisterEntry(
      employee.tenantId,
      employee.id,
      employee.code,
      employee.name,
      employee.nameKana,
      employee.hireDate,
      employee.retireDate && !employee.retireDate.isAfter(asOf) ? employee.retireDate : null,
      personnel.birthDate,
      personnel.gender,
      personnel.address,
      personnel.retireReason,
      Object.freeze(
        employment.history.entries
          .filter((e) => !e.effectiveFrom.isAfter(asOf))
          .map((e) => Object.freeze({ effectiveFrom: e.effectiveFrom, value: Object.freeze({ ...e.value }) })),
      ),
      asOf,
      personnel.statutoryDetails,
      workforceSize,
    );
  }
  /** 不明な項目を補完しない。帳簿の出力ユースケースは、欠けている項目を利用者へ提示する。 */
  get missingFields(): readonly string[] {
    return [
      !this.birthDate ? "birthDate" : null,
      !this.gender ? "gender" : null,
      !this.address ? "address" : null,
      this.retireDate && !this.retireReason ? "retireReason" : null,
      !this.statutoryDetails?.value.careerHistory ? "careerHistory" : null,
      (this.workforceSize === null || this.workforceSize >= 30) && !this.statutoryDetails?.value.workDescription
        ? "workDescription"
        : null,
    ].filter((v) => v !== null);
  }
  requireComplete(): void {
    if (this.missingFields.length) throw new ValidationError("worker_register_incomplete");
  }
}
