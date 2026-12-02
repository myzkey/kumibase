import type { RoleSet } from "../access/access.ts";
import { Membership } from "../membership/membership.ts";
import { NotFoundError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  type Duration,
  type EmailAddress,
  type EmployeeId,
  type InvitationId,
  type InvitationKind,
  type MembershipId,
  type TenantId,
  type Timestamp,
  type TokenHash,
  type UserId,
} from "../shared/values.ts";

export type InvitationProps = {
  id: InvitationId;
  tenantId: TenantId;
  email: EmailAddress;
  kind: InvitationKind;
  employeeId: EmployeeId | null;
  roles: RoleSet;
  tokenHash: TokenHash;
  expiresAt: Timestamp;
  acceptedAt: Timestamp | null;
  createdAt: Timestamp;
};

/**
 * 招待。有効な招待のあるメールアドレスでだけ、ユーザーを作れる(ADR-0012)。
 * 不変条件: 期限内・未受諾のときだけ、宛先と同じメールアドレスのユーザーが受諾でき、受諾すると所属が生まれる。
 */
export class Invitation extends AggregateRoot {
  private constructor(private props: InvitationProps) {
    super();
  }

  static issue(input: {
    id: InvitationId;
    tenantId: TenantId;
    email: EmailAddress;
    kind: InvitationKind;
    employeeId: EmployeeId | null;
    roles: RoleSet;
    tokenHash: TokenHash;
    now: Timestamp;
    validFor: Duration;
  }): Invitation {
    const { now, validFor, ...rest } = input;
    const inv = new Invitation({
      ...rest,
      expiresAt: now.plusSeconds(validFor.seconds),
      acceptedAt: null,
      createdAt: now,
    });
    inv.record({
      type: AuditAction.of("invitation.issue"),
      subject: AuditSubject.ref("invitation", input.id),
      occurredAt: now,
      data: AuditData.of({ kind: input.kind.value, roles: [...input.roles.keys] }),
    });
    return inv;
  }

  static reconstitute(props: InvitationProps): Invitation {
    return new Invitation(props);
  }

  /** いま受諾できるか */
  isPending(now: Timestamp): boolean {
    return this.props.acceptedAt === null && now.isBefore(this.props.expiresAt);
  }

  /**
   * 受諾する。受諾できなければ NotFoundError(招待の存在を漏らさないため、理由を区別しない)。
   * 受諾すると、招待の内容どおりの所属を返す。
   */
  accept(input: { userId: UserId; email: EmailAddress; membershipId: MembershipId; now: Timestamp }): Membership {
    if (!this.isPending(input.now) || !this.props.email.equals(input.email))
      throw new NotFoundError("invalid_invitation");
    this.props = { ...this.props, acceptedAt: input.now };
    const membership = Membership.create({
      id: input.membershipId,
      tenantId: this.props.tenantId,
      userId: input.userId,
      kind: this.props.kind.toMembershipKind(),
      employeeId: this.props.employeeId,
      roles: this.props.roles,
      createdAt: input.now,
    });
    this.record({
      type: AuditAction.of("invitation.accept"),
      subject: AuditSubject.ref("invitation", this.props.id),
      occurredAt: input.now,
      data: AuditData.of({ membershipId: input.membershipId.value, userId: input.userId.value }),
    });
    return membership;
  }

  get id(): InvitationId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get email(): EmailAddress {
    return this.props.email;
  }
  get kind(): InvitationKind {
    return this.props.kind;
  }
  get employeeId(): EmployeeId | null {
    return this.props.employeeId;
  }
  get roles(): RoleSet {
    return this.props.roles;
  }
  get tokenHash(): TokenHash {
    return this.props.tokenHash;
  }
  get expiresAt(): Timestamp {
    return this.props.expiresAt;
  }
  get acceptedAt(): Timestamp | null {
    return this.props.acceptedAt;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

export interface InvitationRepository {
  /** トークンのハッシュで招待を探す(テナントにまたがる識別の操作)。受諾済み・期限切れも返す */
  findByTokenHash(tokenHash: TokenHash): Promise<Invitation | null>;
  /** そのメールアドレスに、受諾できる招待があるか(ユーザー作成の可否の判定) */
  hasPendingFor(email: EmailAddress, now: Timestamp): Promise<boolean>;
  add(invitation: Invitation): void;
  hasPendingEmployee(tenantId: TenantId, employeeId: EmployeeId, now: Timestamp): Promise<boolean>;
  /** 受諾を保存する。未受諾のときだけ成功し、二重の受諾は commit が競合になる */
  saveAcceptance(invitation: Invitation): void;
}
