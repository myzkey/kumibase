import { ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  type EmployeeId,
  type Gender,
  type PostalAddress,
  type RetireReason,
  type TenantId,
  type Timestamp,
  Version,
} from "../shared/values.ts";
import type { StatutoryPersonnelDetails } from "./statutory-personnel.ts";

/** 労働者名簿の個人情報の項目 */
export type PersonnelDetails = {
  birthDate: CalendarDate | null;
  gender: Gender | null;
  address: PostalAddress | null;
  /** 退職・解雇の事由(労基則53条1項9号) */
  retireReason: RetireReason | null;
  statutoryDetails?: StatutoryPersonnelDetails | null;
};

export type PersonnelRecordProps = PersonnelDetails & {
  employeeId: EmployeeId;
  tenantId: TenantId;
  /** 匿名化した日時。匿名化した後は項目を変えられない */
  anonymizedAt: Timestamp | null;
  version: Version;
  updatedAt: Timestamp;
};

const EMPTY: PersonnelDetails = {
  birthDate: null,
  gender: null,
  address: null,
  retireReason: null,
  statutoryDetails: null,
};

/**
 * 労働者名簿の個人情報(労基法107条・労基則53条)。従業員(Employee)とは別の集約にする。
 * - 保存の形が違う: 住所・生年月日は列単位で暗号化する(要件 5)
 * - 見られる人が違う: 労務担当だけが読む
 * - 消し方が違う: 保存期間の経過後に匿名化する(従業員の行と勤怠は残す)
 * イベントには項目の値を入れず、変えた項目の名前だけを入れる。
 */
export class PersonnelRecord extends AggregateRoot {
  private constructor(private props: PersonnelRecordProps) {
    super();
  }

  static create(input: { employeeId: EmployeeId; tenantId: TenantId; now: Timestamp }): PersonnelRecord {
    return new PersonnelRecord({
      ...EMPTY,
      employeeId: input.employeeId,
      tenantId: input.tenantId,
      anonymizedAt: null,
      version: Version.initial(),
      updatedAt: input.now,
    });
  }

  static reconstitute(props: PersonnelRecordProps): PersonnelRecord {
    if (
      props.anonymizedAt !== null &&
      (props.birthDate || props.gender || props.address || props.retireReason || props.statutoryDetails)
    )
      throw new ValidationError("anonymized_record_has_details");
    return new PersonnelRecord(props);
  }

  /** 項目を変える。渡した項目だけを変え、null は「消す」 */
  update(changes: Partial<PersonnelDetails>, now: Timestamp): void {
    if (this.props.anonymizedAt !== null) throw new ValidationError("personnel_record_anonymized");
    const fields: string[] = [];
    const next = { ...this.props };
    for (const key of ["birthDate", "gender", "address", "retireReason"] as const) {
      if (!(key in changes)) continue;
      const before = this.props[key]?.value ?? null;
      const after = changes[key]?.value ?? null;
      if (before === after) continue;
      fields.push(key);
      Object.assign(next, { [key]: changes[key] ?? null });
    }
    if (
      "statutoryDetails" in changes &&
      JSON.stringify(this.props.statutoryDetails?.value ?? null) !==
        JSON.stringify(changes.statutoryDetails?.value ?? null)
    ) {
      fields.push("statutoryDetails");
      next.statutoryDetails = changes.statutoryDetails ?? null;
    }
    if (fields.length === 0) return;
    this.props = { ...next, updatedAt: now };
    this.record({
      type: AuditAction.of("personnel_record.update"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({ fields }),
    });
  }

  /**
   * 匿名化する。保存期間(労基法109条)を過ぎたことは呼び出し側(保存期間の判定)が確かめる。
   * 一度だけ。項目はすべて消える。
   */
  anonymize(now: Timestamp): void {
    if (this.props.anonymizedAt !== null) throw new ValidationError("personnel_record_anonymized");
    this.props = { ...this.props, ...EMPTY, anonymizedAt: now, updatedAt: now };
    this.record({
      type: AuditAction.of("personnel_record.anonymize"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({}),
    });
  }

  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get birthDate(): CalendarDate | null {
    return this.props.birthDate;
  }
  get gender(): Gender | null {
    return this.props.gender;
  }
  get address(): PostalAddress | null {
    return this.props.address;
  }
  get retireReason(): RetireReason | null {
    return this.props.retireReason;
  }
  get statutoryDetails(): StatutoryPersonnelDetails | null {
    return this.props.statutoryDetails ?? null;
  }
  get anonymizedAt(): Timestamp | null {
    return this.props.anonymizedAt;
  }
  get version(): Version {
    return this.props.version;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface PersonnelRecordRepository {
  findByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<PersonnelRecord | null>;
  add(record: PersonnelRecord): void;
  update(record: PersonnelRecord): void;
}
