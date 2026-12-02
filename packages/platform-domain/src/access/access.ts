import { ForbiddenError, ValidationError } from "../shared/errors.ts";
import type { EmployeeId } from "../shared/values.ts";

/**
 * 業務の認可(権限 × 範囲)。認証(誰か)とは分ける(ADR-0012)。
 * - 範囲は本人(self)とテナント全体(tenant)から始める。部署の木を入れるときに部署・部署と配下を足す
 * - ロールは権限の束。1人に複数のロールを付けられ、実際の権限はその和(広い範囲が勝つ)
 */
export const PERMISSIONS = [
  "tenant.manage",
  "member.view",
  "member.manage",
  "invitation.manage",
  "audit.view",
  "attendance.view",
  "attendance.punch",
  "attendance.manage",
  "attendance.request.submit",
  "attendance.request.approve",
  "attendance.close",
  "attendance.export",
  "leave.view",
  "leave.manage",
  "agreement.manage",
  "personnel.view",
  "personnel.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type PermissionScope = "self" | "tenant";

const SCOPE_RANK: Record<PermissionScope, number> = { self: 1, tenant: 2 };

export const ROLE_KEYS = ["admin", "hr", "advisor", "member"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** 同梱のロール。カスタムのロールは将来、テナントの設定として持つ */
export const BUILT_IN_ROLES: Record<RoleKey, { label: string; grants: Partial<Record<Permission, PermissionScope>> }> =
  {
    admin: {
      label: "管理者",
      grants: {
        "tenant.manage": "tenant",
        "member.view": "tenant",
        "member.manage": "tenant",
        "invitation.manage": "tenant",
        "audit.view": "tenant",
        "attendance.view": "tenant",
        "attendance.punch": "self",
        "attendance.manage": "tenant",
        "attendance.request.submit": "self",
        "attendance.request.approve": "tenant",
        "attendance.close": "tenant",
        "attendance.export": "tenant",
        "leave.view": "tenant",
        "leave.manage": "tenant",
        "agreement.manage": "tenant",
        "personnel.view": "tenant",
        "personnel.manage": "tenant",
      },
    },
    hr: {
      label: "労務担当",
      grants: {
        "member.view": "tenant",
        "member.manage": "tenant",
        "invitation.manage": "tenant",
        "attendance.view": "tenant",
        "attendance.punch": "self",
        "attendance.manage": "tenant",
        "attendance.request.submit": "self",
        "attendance.request.approve": "tenant",
        "attendance.close": "tenant",
        "attendance.export": "tenant",
        "leave.view": "tenant",
        "leave.manage": "tenant",
        "agreement.manage": "tenant",
        "personnel.view": "tenant",
        "personnel.manage": "tenant",
      },
    },
    advisor: {
      label: "外部の専門家(社労士など)",
      grants: { "member.view": "tenant", "attendance.view": "tenant", "attendance.export": "tenant" },
    },
    member: {
      label: "従業員",
      grants: {
        "member.view": "self",
        "attendance.view": "self",
        "attendance.punch": "self",
        "attendance.request.submit": "self",
        "leave.view": "self",
      },
    },
  };

/** ロールの集合(値オブジェクト)。空でなく、同梱のロールだけからなる */
export class RoleSet {
  private constructor(readonly keys: readonly RoleKey[]) {}

  static of(values: readonly string[]): RoleSet {
    const keys: RoleKey[] = [];
    for (const v of values) {
      const key = ROLE_KEYS.find((k) => k === v);
      if (!key) throw new ValidationError("invalid_role", `unknown role: ${v}`);
      if (!keys.includes(key)) keys.push(key);
    }
    if (keys.length === 0) throw new ValidationError("roles_required");
    return new RoleSet(keys.toSorted());
  }

  equals(other: RoleSet): boolean {
    return other.keys.length === this.keys.length && other.keys.every((k, i) => k === this.keys[i]);
  }

  /** 権限ごとの最も広い範囲 */
  grants(): Map<Permission, PermissionScope> {
    const out = new Map<Permission, PermissionScope>();
    for (const key of this.keys) {
      for (const permission of PERMISSIONS) {
        const scope = BUILT_IN_ROLES[key].grants[permission];
        if (!scope) continue;
        const current = out.get(permission);
        if (!current || SCOPE_RANK[scope] > SCOPE_RANK[current]) out.set(permission, scope);
      }
    }
    return out;
  }

  toJSON(): readonly RoleKey[] {
    return this.keys;
  }
}

/**
 * 認可の判定(ドメインサービス)。権限が無ければ ForbiddenError。
 * 対象が従業員なら、self の範囲では本人の従業員だけを許す。
 */
export function authorize(
  subject: { roles: RoleSet; employeeId: EmployeeId | null },
  permission: Permission,
  target: { employeeId?: EmployeeId } = {},
): PermissionScope {
  // 従業員本人の閲覧・打刻は、付けた業務ロールにかかわらず保持する(要件4)。
  const personal =
    subject.employeeId !== null &&
    ["member.view", "attendance.view", "attendance.punch", "attendance.request.submit", "leave.view"].includes(
      permission,
    );
  const scope = subject.roles.grants().get(permission) ?? (personal ? "self" : undefined);
  if (scope === "tenant") return scope;
  if (
    scope === "self" &&
    (target.employeeId === undefined || (subject.employeeId !== null && target.employeeId.equals(subject.employeeId)))
  )
    return scope;
  throw new ForbiddenError("forbidden", `permission ${permission} is required`);
}
