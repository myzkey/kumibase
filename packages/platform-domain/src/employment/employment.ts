import { ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import { EffectiveHistory } from "../shared/history.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  type DepartmentId,
  type EmployeeId,
  type EmploymentType,
  type JobTitle,
  type TenantId,
  type Timestamp,
  Version,
  type WorkplaceId,
} from "../shared/values.ts";

/** ある時点の雇用条件(値オブジェクト) */
export type EmploymentTerms = {
  readonly workplaceId: WorkplaceId;
  readonly departmentId: DepartmentId | null;
  readonly jobTitle: JobTitle | null;
  readonly employmentType: EmploymentType;
};

export type EmploymentHistoryProps = {
  employeeId: EmployeeId;
  tenantId: TenantId;
  history: EffectiveHistory<EmploymentTerms>;
  version: Version;
  updatedAt: Timestamp;
};

/**
 * 雇用条件の履歴(従業員ごとに1つ)。異動・雇用形態の変更を版で表し、過去の日の条件は変わらない。
 * 勤怠に固有の条件(勤務制度・有給の付与の区分)は勤怠の集約(AttendanceAssignment)が持つ。
 * 共通基盤は勤怠を知らないため。
 */
export class EmploymentHistory extends AggregateRoot {
  private constructor(private props: EmploymentHistoryProps) {
    super();
  }

  /** 入社日から始める。最初の版は入社日からに限る */
  static start(input: {
    employeeId: EmployeeId;
    tenantId: TenantId;
    hireDate: CalendarDate;
    terms: EmploymentTerms;
    now: Timestamp;
  }): EmploymentHistory {
    const h = new EmploymentHistory({
      employeeId: input.employeeId,
      tenantId: input.tenantId,
      history: EffectiveHistory.start(input.hireDate, input.terms),
      version: Version.initial(),
      updatedAt: input.now,
    });
    h.changed(input.hireDate, input.terms, input.now);
    return h;
  }

  static reconstitute(props: EmploymentHistoryProps): EmploymentHistory {
    return new EmploymentHistory(props);
  }

  /** 新しい条件を、effectiveFrom から適用する。最後の版より後の日に限る */
  change(effectiveFrom: CalendarDate, terms: EmploymentTerms, now: Timestamp): void {
    this.props = { ...this.props, history: this.props.history.append(effectiveFrom, terms), updatedAt: now };
    this.changed(effectiveFrom, terms, now);
  }

  /** その日の条件。入社前なら null */
  termsOn(date: CalendarDate): EmploymentTerms | null {
    return this.props.history.on(date);
  }

  /** 退職日より後に始まる版があれば拒否する(退職の手続きでアプリケーション層が確かめる) */
  ensureNoChangeAfter(retireDate: CalendarDate): void {
    if (this.props.history.latest.effectiveFrom.isAfter(retireDate))
      throw new ValidationError("employment_change_after_retirement");
  }

  private changed(effectiveFrom: CalendarDate, terms: EmploymentTerms, now: Timestamp): void {
    this.record({
      type: AuditAction.of("employment.change"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({
        effectiveFrom: effectiveFrom.value,
        workplaceId: terms.workplaceId.value,
        departmentId: terms.departmentId?.value ?? null,
        employmentType: terms.employmentType.value,
      }),
    });
  }

  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get history(): EffectiveHistory<EmploymentTerms> {
    return this.props.history;
  }
  get version(): Version {
    return this.props.version;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface EmploymentHistoryRepository {
  findByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<EmploymentHistory | null>;
  add(history: EmploymentHistory): void;
  /** 読み込んだ版のときだけ、増えた版を追記する(楽観ロック) */
  update(history: EmploymentHistory): void;
}
