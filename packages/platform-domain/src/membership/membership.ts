import { type Permission, type PermissionScope, type RoleSet, authorize } from "../access/access.ts";
import { ForbiddenError, ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import { AuditAction, AuditData, AuditSubject, Version } from "../shared/values.ts";
import type { EmployeeId, MembershipId, MembershipKind, TenantId, Timestamp, UserId } from "../shared/values.ts";

export type MembershipProps = {
  id: MembershipId;
  tenantId: TenantId;
  userId: UserId;
  kind: MembershipKind;
  employeeId: EmployeeId | null;
  roles: RoleSet;
  createdAt: Timestamp;
  version?: Version;
  suspendedAt?: Timestamp | null;
};

/** ログインするユーザーとテナントの結び付き。業務の認可の主体 */
export class Membership extends AggregateRoot {
  private constructor(private props: MembershipProps) {
    super();
  }

  /** 招待の受諾で作られる(Invitation#accept)。直接は作らない */
  static create(props: MembershipProps): Membership {
    Membership.validate(props);
    return new Membership({ ...props });
  }

  static reconstitute(props: MembershipProps): Membership {
    Membership.validate(props);
    return new Membership({ ...props });
  }

  get version(): Version {
    return this.props.version ?? Version.initial();
  }
  get suspendedAt(): Timestamp | null {
    return this.props.suspendedAt ?? null;
  }
  get isActive(): boolean {
    return this.suspendedAt === null;
  }
  suspend(by: UserId, now: Timestamp): void {
    if (by.equals(this.props.userId)) throw new ForbiddenError("self_membership_suspend");
    if (now.value < this.props.createdAt.value) throw new ValidationError("membership_time_before_creation");
    if (!this.isActive) return;
    this.props = { ...this.props, suspendedAt: now };
    this.record({
      type: AuditAction.of("membership.suspend"),
      subject: AuditSubject.ref("membership", this.id),
      occurredAt: now,
      data: AuditData.of({}),
    });
  }
  reactivate(by: UserId, now: Timestamp): void {
    if (by.equals(this.props.userId)) throw new ForbiddenError("self_membership_change");
    if (now.value < (this.suspendedAt?.value ?? this.props.createdAt.value))
      throw new ValidationError("membership_time_before_creation");
    if (this.isActive) return;
    this.props = { ...this.props, suspendedAt: null };
    this.record({
      type: AuditAction.of("membership.reactivate"),
      subject: AuditSubject.ref("membership", this.id),
      occurredAt: now,
      data: AuditData.of({}),
    });
  }
  private static validate(props: MembershipProps): void {
    if (props.suspendedAt && props.suspendedAt.value < props.createdAt.value)
      throw new ValidationError("membership_time_before_creation");
    if (props.kind.value === "external" && props.employeeId !== null)
      throw new ValidationError("invalid_membership_employee");
  }
  /** 操作者の member.manage の権限は呼び出し側で確認。自分のロール変更は禁止する。 */
  changeRoles(roles: RoleSet, by: UserId, now: Timestamp): void {
    if (by.equals(this.props.userId)) throw new ForbiddenError("self_role_change");
    if (this.props.roles.equals(roles)) return;
    const beforeRoles = [...this.props.roles.keys];
    this.props = { ...this.props, roles };
    this.record({
      type: AuditAction.of("membership.change_roles"),
      subject: AuditSubject.ref("membership", this.props.id),
      occurredAt: now,
      data: AuditData.of({ beforeRoles, roles: [...roles.keys] }),
    });
  }

  linkEmployee(employeeId: EmployeeId | null, by: UserId, now: Timestamp): void {
    if (this.kind.value === "external" && employeeId) throw new ValidationError("invalid_membership_employee");
    if (by.equals(this.userId) && this.employeeId && this.employeeId.value !== employeeId?.value)
      throw new ForbiddenError("self_employee_reassignment");
    if (this.employeeId?.value === employeeId?.value || (this.employeeId === null && employeeId === null)) return;
    const beforeEmployeeId = this.employeeId?.value ?? null;
    this.props = { ...this.props, employeeId };
    this.record({
      type: AuditAction.of("membership.link_employee"),
      subject: AuditSubject.ref("membership", this.id),
      occurredAt: now,
      data: AuditData.of({ beforeEmployeeId, employeeId: employeeId?.value ?? null }),
    });
  }

  /** 権限の判定。権限が無ければ ForbiddenError */
  authorize(permission: Permission, target: { employeeId?: EmployeeId } = {}): PermissionScope {
    if (!this.isActive) throw new ForbiddenError("membership_suspended");
    return authorize({ roles: this.props.roles, employeeId: this.props.employeeId }, permission, target);
  }

  get id(): MembershipId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get kind(): MembershipKind {
    return this.props.kind;
  }
  get employeeId(): EmployeeId | null {
    return this.props.employeeId;
  }
  get roles(): RoleSet {
    return this.props.roles;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

export interface MembershipRepository {
  /** ユーザーの所属の一覧(テナントにまたがる識別の操作) */
  listByUser(userId: UserId): Promise<Membership[]>;
  listByTenant(tenantId: TenantId): Promise<Membership[]>;
  /** 追加する。同じユーザーが同じテナントに二重に所属すれば、commit が競合になる */
  add(membership: Membership): void;
  update(membership: Membership): void;
}

/** ロール変更は、読んだ時点のロールが変わっていないときだけ確定する。 */
export interface MembershipRolesRepository {
  saveRoles(membership: Membership, expectedRoles: RoleSet): void;
}
