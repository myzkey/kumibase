import { ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type DepartmentId,
  type DepartmentName,
  LIMITS,
  type TenantId,
  type Timestamp,
  Version,
} from "../shared/values.ts";

export type DepartmentProps = {
  id: DepartmentId;
  tenantId: TenantId;
  name: DepartmentName;
  /** 親の部署。最上位なら null */
  parentId: DepartmentId | null;
  /** 廃止した日時。廃止した部署には人を配属できない(履歴の参照先としては残る) */
  closedAt: Timestamp | null;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 部署。木の形(親は1つ)。承認者・閲覧の範囲(部署と配下)の判定に使う。
 * 木の全体にかかわる不変条件(循環しない・深さの上限)は DepartmentTree で確かめる。
 */
export class Department extends AggregateRoot {
  private constructor(private props: DepartmentProps) {
    super();
  }

  static create(input: {
    id: DepartmentId;
    tenantId: TenantId;
    name: DepartmentName;
    parent: Department | null;
    tree: DepartmentTree;
    now: Timestamp;
  }): Department {
    const parentId = input.parent?.id ?? null;
    if (input.parent) {
      if (
        !input.parent.tenantId.equals(input.tenantId) ||
        !input.tree.tenantId?.equals(input.tenantId) ||
        !input.tree.contains(input.parent.id)
      )
        throw new ValidationError("department_tenant_mismatch");
      input.parent.requireOpen();
      if (input.tree.depthOf(input.parent.id) + 1 > LIMITS.departmentDepth.max)
        throw new ValidationError("department_too_deep");
    }
    const d = new Department({
      id: input.id,
      tenantId: input.tenantId,
      name: input.name,
      parentId,
      closedAt: null,
      version: Version.initial(),
      createdAt: input.now,
      updatedAt: input.now,
    });
    d.record({
      type: AuditAction.of("department.create"),
      subject: AuditSubject.ref("department", input.id),
      occurredAt: input.now,
      data: AuditData.of({ parentId: parentId?.value ?? null }),
    });
    return d;
  }

  static reconstitute(props: DepartmentProps): Department {
    return new Department(props);
  }

  rename(name: DepartmentName, now: Timestamp): void {
    this.requireOpen();
    if (this.props.name.equals(name)) return;
    this.props = { ...this.props, name, updatedAt: now };
    this.changed("department.rename", now, { fields: ["name"] });
  }

  /** 親を付け替える。自分自身・自分の配下の下には動かせない */
  moveUnder(parent: Department | null, tree: DepartmentTree, now: Timestamp): void {
    this.requireOpen();
    const parentId = parent?.id ?? null;
    if ((parentId?.value ?? null) === (this.props.parentId?.value ?? null)) return;
    if (parent) {
      if (!parent.tenantId.equals(this.tenantId) || !tree.tenantId?.equals(this.tenantId) || !tree.contains(parent.id))
        throw new ValidationError("department_tenant_mismatch");
      parent.requireOpen();
      if (parent.id.equals(this.props.id) || tree.isDescendant(parent.id, this.props.id))
        throw new ValidationError("department_cycle");
      if (tree.depthOf(parent.id) + 1 + tree.heightOf(this.props.id) > LIMITS.departmentDepth.max)
        throw new ValidationError("department_too_deep");
    }
    this.props = { ...this.props, parentId, updatedAt: now };
    this.changed("department.move", now, { parentId: parentId?.value ?? null });
  }

  /** 廃止する。配下に廃止していない部署があれば廃止できない */
  close(tree: DepartmentTree, now: Timestamp): void {
    this.requireOpen();
    if (tree.hasOpenChildren(this.props.id)) throw new ValidationError("department_has_children");
    this.props = { ...this.props, closedAt: now, updatedAt: now };
    this.changed("department.close", now, {});
  }

  requireOpen(): void {
    if (this.props.closedAt !== null) throw new ValidationError("department_closed");
  }

  private changed(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("department", this.props.id),
      occurredAt: now,
      data: AuditData.of(data),
    });
  }

  get id(): DepartmentId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get name(): DepartmentName {
    return this.props.name;
  }
  get parentId(): DepartmentId | null {
    return this.props.parentId;
  }
  get closedAt(): Timestamp | null {
    return this.props.closedAt;
  }
  get isOpen(): boolean {
    return this.props.closedAt === null;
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

/**
 * 部署の木(ドメインサービス)。テナントの全部署から作り、木の全体にかかわる判定をする。
 * 読み込んだ木が循環していれば、作る時点で拒否する(DB に不正な親子関係が入っていても気づける)。
 */
export class DepartmentTree {
  private readonly parentOf = new Map<string, string | null>();
  private readonly open = new Map<string, boolean>();
  readonly tenantId: TenantId | null;

  private constructor(departments: readonly Department[]) {
    this.tenantId = departments[0]?.tenantId ?? null;
    for (const d of departments) {
      if (!this.tenantId?.equals(d.tenantId)) throw new ValidationError("department_tenant_mismatch");
      if (this.parentOf.has(d.id.value)) throw new ValidationError("duplicate_department");
      this.parentOf.set(d.id.value, d.parentId?.value ?? null);
      this.open.set(d.id.value, d.isOpen);
    }
    for (const d of departments) {
      if (d.parentId && !this.parentOf.has(d.parentId.value)) throw new ValidationError("department_parent_missing");
      if (this.depthOf(d.id) > LIMITS.departmentDepth.max) throw new ValidationError("department_too_deep");
    }
  }

  static of(departments: readonly Department[]): DepartmentTree {
    return new DepartmentTree(departments);
  }

  contains(id: DepartmentId): boolean {
    return this.parentOf.has(id.value);
  }

  /** 最上位を 1 とする深さ */
  depthOf(id: DepartmentId): number {
    let depth = 0;
    let cur: string | null = id.value;
    const seen = new Set<string>();
    while (cur !== null) {
      if (seen.has(cur)) throw new ValidationError("department_cycle");
      seen.add(cur);
      depth++;
      cur = this.parentOf.get(cur) ?? null;
    }
    return depth;
  }

  /** id を根とする部分木の高さ(id 自身だけなら 1) */
  heightOf(id: DepartmentId): number {
    const children = [...this.parentOf].filter(([, p]) => p === id.value).map(([c]) => c);
    let h = 0;
    for (const c of children) h = Math.max(h, this.heightOfValue(c));
    return h + 1;
  }

  private heightOfValue(id: string): number {
    let h = 0;
    for (const [c, p] of this.parentOf) if (p === id) h = Math.max(h, this.heightOfValue(c));
    return h + 1;
  }

  /** candidate が ancestor の配下(子・孫…)か */
  isDescendant(candidate: DepartmentId, ancestor: DepartmentId): boolean {
    let cur = this.parentOf.get(candidate.value) ?? null;
    while (cur !== null) {
      if (cur === ancestor.value) return true;
      cur = this.parentOf.get(cur) ?? null;
    }
    return false;
  }

  /** id とその配下の部署の ID(閲覧・承認の範囲「部署と配下」に使う) */
  subtreeOf(id: DepartmentId): string[] {
    const result = [id.value];
    for (let i = 0; i < result.length; i++) for (const [c, p] of this.parentOf) if (p === result[i]) result.push(c);
    return result;
  }

  hasOpenChildren(id: DepartmentId): boolean {
    for (const [c, p] of this.parentOf) if (p === id.value && this.open.get(c)) return true;
    return false;
  }
}

export interface DepartmentRepository {
  findById(tenantId: TenantId, id: DepartmentId): Promise<Department | null>;
  listByTenant(tenantId: TenantId): Promise<Department[]>;
  add(department: Department): void;
  update(department: Department): void;
}
