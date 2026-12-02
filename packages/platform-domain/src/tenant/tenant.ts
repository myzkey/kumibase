import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type EnterpriseSize,
  type TenantId,
  type TenantName,
  type Timestamp,
} from "../shared/values.ts";

export type TenantProps = {
  id: TenantId;
  name: TenantName;
  /** 事業の規模(法令の猶予措置の判定に使う) */
  size: EnterpriseSize;
  createdAt: Timestamp;
};

/** テナント(会社)。1社1インスタンスの配備では1件だけ */
export class Tenant extends AggregateRoot {
  private constructor(private readonly props: TenantProps) {
    super();
  }

  static create(props: TenantProps): Tenant {
    const t = new Tenant(props);
    t.record({
      type: AuditAction.of("tenant.create"),
      subject: AuditSubject.ref("tenant", props.id),
      occurredAt: props.createdAt,
      data: AuditData.of({ size: props.size.value }),
    });
    return t;
  }

  /** 永続化された状態から作り直す(イベントは発行しない) */
  static reconstitute(props: TenantProps): Tenant {
    return new Tenant(props);
  }

  get id(): TenantId {
    return this.props.id;
  }
  get name(): TenantName {
    return this.props.name;
  }
  get size(): EnterpriseSize {
    return this.props.size;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

/** テナントのリポジトリ。add などの変更は作業単位に積まれ、commit で確定する */
export interface TenantRepository {
  count(): Promise<number>;
  listAll(): Promise<Tenant[]>;
  findById(id: TenantId): Promise<Tenant | null>;
  /** 最初のテナントとして追加する。初期登録が同時に2回走っても、一方の commit は競合になる */
  addFirst(tenant: Tenant): void;
}
