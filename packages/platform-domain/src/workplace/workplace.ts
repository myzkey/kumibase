import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type TenantId,
  type Timestamp,
  type TimeZone,
  Version,
  type WorkplaceId,
  type WorkplaceName,
} from "../shared/values.ts";

export type WorkplaceProps = {
  id: WorkplaceId;
  tenantId: TenantId;
  name: WorkplaceName;
  /**
   * 特例措置対象事業場(労基則25条の2。常時10人未満の商業・映画演劇業・保健衛生業・接客娯楽業)。
   * 週の法定労働時間が 44 時間になる。該当するかの判断は会社が行い、ここには結果だけを持つ
   */
  specialMeasure: boolean;
  timeZone: TimeZone;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 事業場。36協定・就業規則・特例措置は事業場の単位で適用される(労基法の適用単位)。
 * 1つの会社に複数の事業場があり得る。
 */
export class Workplace extends AggregateRoot {
  private constructor(private props: WorkplaceProps) {
    super();
  }

  static create(input: {
    id: WorkplaceId;
    tenantId: TenantId;
    name: WorkplaceName;
    specialMeasure: boolean;
    timeZone: TimeZone;
    now: Timestamp;
  }): Workplace {
    const { now, ...rest } = input;
    const w = new Workplace({ ...rest, version: Version.initial(), createdAt: now, updatedAt: now });
    w.record({
      type: AuditAction.of("workplace.create"),
      subject: AuditSubject.ref("workplace", input.id),
      occurredAt: now,
      data: AuditData.of({ specialMeasure: input.specialMeasure, timeZone: input.timeZone.value }),
    });
    return w;
  }

  static reconstitute(props: WorkplaceProps): Workplace {
    return new Workplace(props);
  }

  rename(name: WorkplaceName, now: Timestamp): void {
    if (this.props.name.equals(name)) return;
    this.props = { ...this.props, name, updatedAt: now };
    this.changed(now, { fields: ["name"] });
  }

  /** 特例措置の該当を変える。過去の日の集計には影響させず、適用はアプリケーション層が日付で区切る */
  setSpecialMeasure(specialMeasure: boolean, now: Timestamp): void {
    if (this.props.specialMeasure === specialMeasure) return;
    this.props = { ...this.props, specialMeasure, updatedAt: now };
    this.changed(now, { fields: ["special_measure"], specialMeasure });
  }

  changeTimeZone(timeZone: TimeZone, now: Timestamp): void {
    if (this.props.timeZone.equals(timeZone)) return;
    this.props = { ...this.props, timeZone, updatedAt: now };
    this.changed(now, { fields: ["time_zone"], timeZone: timeZone.value });
  }

  private changed(now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of("workplace.update"),
      subject: AuditSubject.ref("workplace", this.props.id),
      occurredAt: now,
      data: AuditData.of(data),
    });
  }

  get id(): WorkplaceId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get name(): WorkplaceName {
    return this.props.name;
  }
  get specialMeasure(): boolean {
    return this.props.specialMeasure;
  }
  get timeZone(): TimeZone {
    return this.props.timeZone;
  }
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

export interface WorkplaceRepository {
  findById(tenantId: TenantId, id: WorkplaceId): Promise<Workplace | null>;
  listByTenant(tenantId: TenantId): Promise<Workplace[]>;
  add(workplace: Workplace): void;
  /** 読み込んだ版のときだけ更新する(楽観ロック) */
  update(workplace: Workplace): void;
}
