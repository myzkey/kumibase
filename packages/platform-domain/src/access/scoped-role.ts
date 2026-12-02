import type { DepartmentTree } from "../department/department.ts";
import { ForbiddenError, ValidationError } from "../shared/errors.ts";
import {
  LIMITS,
  requireOneOf,
  requireText,
  StringValue,
  type DepartmentId,
  type EmployeeId,
  type TenantId,
} from "../shared/values.ts";
import { BUILT_IN_ROLES, PERMISSIONS, type Permission, type RoleKey } from "./access.ts";

export class RoleName extends StringValue {
  declare private readonly brand: "RoleName";
  static of(value: string): RoleName {
    return new RoleName(requireText(value, "role_name", LIMITS.roleName.max));
  }
}
export class PermissionName extends StringValue {
  declare private readonly brand: "PermissionName";
  static of(value: string): PermissionName {
    return new PermissionName(requireOneOf(PERMISSIONS, value, "permission"));
  }
  get permission(): Permission {
    return requireOneOf(PERMISSIONS, this.value, "permission");
  }
}
export class AccessScope {
  private constructor(
    readonly kind: "self" | "department" | "department_tree" | "tenant",
    readonly departmentId: DepartmentId | null,
  ) {}
  static self(): AccessScope {
    return new AccessScope("self", null);
  }
  static tenant(): AccessScope {
    return new AccessScope("tenant", null);
  }
  static department(id: DepartmentId, descendants: boolean): AccessScope {
    return new AccessScope(descendants ? "department_tree" : "department", id);
  }
}
export type PermissionGrant = { readonly permission: PermissionName; readonly scope: AccessScope };
/** 複数のロールの権限は和。同じ権限でも別の部署の範囲は失わない。 */
export class ScopedRole {
  private constructor(
    readonly name: RoleName,
    readonly grants: readonly PermissionGrant[],
  ) {}
  static of(name: RoleName, grants: readonly PermissionGrant[]): ScopedRole {
    if (!grants.length || grants.length > LIMITS.roleGrants.max) throw new ValidationError("invalid_role_grants");
    return new ScopedRole(name, Object.freeze(grants.map((g) => Object.freeze({ ...g }))));
  }
  static builtIn(key: RoleKey): ScopedRole {
    const grants: PermissionGrant[] = [];
    for (const permission of PERMISSIONS) {
      const scope = BUILT_IN_ROLES[key].grants[permission];
      if (scope)
        grants.push({
          permission: PermissionName.of(permission),
          scope: scope === "tenant" ? AccessScope.tenant() : AccessScope.self(),
        });
    }
    return ScopedRole.of(RoleName.of(key), grants);
  }
  static approver(departmentId: DepartmentId, descendants: boolean): ScopedRole {
    return ScopedRole.of(
      RoleName.of("approver"),
      ["attendance.view", "attendance.request.approve"].map((permission) => ({
        permission: PermissionName.of(permission),
        scope: AccessScope.department(departmentId, descendants),
      })),
    );
  }
}
export type AccessSubject = { tenantId: TenantId; employeeId: EmployeeId | null; roles: readonly ScopedRole[] };
export type AccessTarget = { tenantId: TenantId; employeeId?: EmployeeId; departmentId?: DepartmentId };
/** 部署の木は対象テナントのものを渡す。範囲が部署のときは対象部署を省略できない。 */
export const ScopedAuthorization = {
  allows(subject: AccessSubject, permission: PermissionName, target: AccessTarget, tree: DepartmentTree): boolean {
    if (!subject.tenantId.equals(target.tenantId)) return false;
    const self = subject.employeeId !== null && target.employeeId?.equals(subject.employeeId) === true;
    const personal = [
      "member.view",
      "attendance.view",
      "attendance.punch",
      "attendance.request.submit",
      "leave.view",
    ].includes(permission.value);
    if (personal && self) return true;
    // 自分自身の権限・雇用条件の変更は、管理者でも認めない。本人打刻・申請は他人へ拡張しない。
    if (self && ["member.manage", "attendance.manage"].includes(permission.value)) return false;
    if (!self && ["attendance.punch", "attendance.request.submit"].includes(permission.value)) return false;
    return subject.roles.some((role) =>
      role.grants.some((grant) => {
        if (!grant.permission.equals(permission)) return false;
        const scope = grant.scope;
        if (scope.kind === "tenant") return true;
        if (scope.kind === "self") return self;
        if (!scope.departmentId || !target.departmentId) return false;
        if (!tree.tenantId?.equals(subject.tenantId)) return false;
        if (!tree.contains(scope.departmentId) || !tree.contains(target.departmentId)) return false;
        return (
          target.departmentId.equals(scope.departmentId) ||
          (scope.kind === "department_tree" && tree.isDescendant(target.departmentId, scope.departmentId))
        );
      }),
    );
  },
  require(subject: AccessSubject, permission: PermissionName, target: AccessTarget, tree: DepartmentTree): void {
    if (!ScopedAuthorization.allows(subject, permission, target, tree)) throw new ForbiddenError("forbidden");
  },
};
