import { ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  type EmployeeCode,
  type EmployeeId,
  type PersonName,
  type PersonNameKana,
  type TenantId,
  type Timestamp,
  Version,
} from "../shared/values.ts";

export type EmployeeProps = {
  id: EmployeeId;
  tenantId: TenantId;
  code: EmployeeCode;
  name: PersonName;
  nameKana: PersonNameKana | null;
  hireDate: CalendarDate;
  retireDate: CalendarDate | null;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 従業員(業務上の人)。ログインするユーザーとは別のもの(ADR-0012)。
 * 雇用条件の履歴(所属・事業場・適用する制度)は、0.3 以降で別の集約として持つ。
 */
export class Employee extends AggregateRoot {
  private constructor(private props: EmployeeProps) {
    super();
  }

  static register(input: {
    id: EmployeeId;
    tenantId: TenantId;
    code: EmployeeCode;
    name: PersonName;
    nameKana: PersonNameKana | null;
    hireDate: CalendarDate;
    now: Timestamp;
  }): Employee {
    const e = new Employee({
      ...input,
      retireDate: null,
      version: Version.initial(),
      createdAt: input.now,
      updatedAt: input.now,
    });
    e.record({
      type: AuditAction.of("employee.register"),
      subject: AuditSubject.ref("employee", input.id),
      occurredAt: input.now,
      data: AuditData.of({ code: input.code.value }),
    });
    return e;
  }

  static reconstitute(props: EmployeeProps): Employee {
    return new Employee(props);
  }

  rename(name: PersonName, nameKana: PersonNameKana | null, now: Timestamp): void {
    if (this.props.name.equals(name) && (this.props.nameKana?.value ?? null) === (nameKana?.value ?? null)) return;
    this.props = { ...this.props, name, nameKana, updatedAt: now };
    this.record({
      type: AuditAction.of("employee.rename"),
      subject: AuditSubject.ref("employee", this.props.id),
      occurredAt: now,
      data: AuditData.of({ fields: ["name", "name_kana"] }),
    });
  }

  retire(retireDate: CalendarDate, now: Timestamp, reference?: string): void {
    if (!retireDate.isAfter(this.props.hireDate) && !retireDate.equals(this.props.hireDate))
      throw new ValidationError("retire_before_hire");
    this.props = { ...this.props, retireDate, updatedAt: now };
    this.record({
      type: AuditAction.of("employee.retire"),
      subject: AuditSubject.ref("employee", this.props.id),
      occurredAt: now,
      data: AuditData.of({ retireDate: retireDate.value, ...(reference ? { reference } : {}) }),
    });
  }

  get id(): EmployeeId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get code(): EmployeeCode {
    return this.props.code;
  }
  get name(): PersonName {
    return this.props.name;
  }
  get nameKana(): PersonNameKana | null {
    return this.props.nameKana;
  }
  get hireDate(): CalendarDate {
    return this.props.hireDate;
  }
  get retireDate(): CalendarDate | null {
    return this.props.retireDate;
  }
  /** 読み込んだ時点の版。update はこの版のときだけ成功し、版を1つ進める */
  get version(): Version {
    return this.props.version;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface EmployeeRepository {
  findById(tenantId: TenantId, id: EmployeeId): Promise<Employee | null>;
  listByTenant(tenantId: TenantId): Promise<Employee[]>;
  /** 追加する。社員番号がテナントの中で重複すれば、commit が競合になる */
  add(employee: Employee): void;
  /** 読み込んだ版のときだけ更新する(楽観ロック)。他の人が先に更新していれば commit が競合になる */
  update(employee: Employee): void;
}
