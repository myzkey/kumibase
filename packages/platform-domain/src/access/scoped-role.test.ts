import { describe, expect, it } from "vitest";

import { Department, DepartmentTree } from "../department/department.ts";
import { Membership } from "../membership/membership.ts";
import { DepartmentId, DepartmentName, EmployeeId, UserId } from "../shared/values.ts";
import { MembershipId, MembershipKind } from "../shared/values.ts";
import { newEmployee, newTenant, time } from "../test-helpers.ts";
import { RoleSet } from "./access.ts";
import { AccessScope, PermissionName, RoleName, ScopedAuthorization, ScopedRole } from "./scoped-role.ts";
const t = newTenant();
const makeDept = (name: string, parent: Department | null, tree: DepartmentTree) =>
  Department.create({
    id: DepartmentId.of(crypto.randomUUID()),
    tenantId: t,
    name: DepartmentName.of(name),
    parent,
    tree,
    now: time(1),
  });
const root = makeDept("本社", null, DepartmentTree.of([]));
const child = makeDept("開発", root, DepartmentTree.of([root]));
const sibling = makeDept("営業", null, DepartmentTree.of([root, child]));
const tree = DepartmentTree.of([root, child, sibling]);
const me = EmployeeId.of(crypto.randomUUID()),
  other = EmployeeId.of(crypto.randomUUID());
describe("権限と部署の範囲", () => {
  it("部署だけと部署配下を区別し、別の部署・未指定部署を許可しない", () => {
    const target = { tenantId: t, employeeId: other, departmentId: child.id };
    const subject = { tenantId: t, employeeId: me, roles: [ScopedRole.approver(root.id, false)] };
    expect(ScopedAuthorization.allows(subject, PermissionName.of("attendance.view"), target, tree)).toBe(false);
    expect(
      ScopedAuthorization.allows(
        { ...subject, roles: [ScopedRole.approver(root.id, true)] },
        PermissionName.of("attendance.view"),
        target,
        tree,
      ),
    ).toBe(true);
    expect(
      ScopedAuthorization.allows(
        subject,
        PermissionName.of("attendance.request.approve"),
        { ...target, departmentId: root.id },
        tree,
      ),
    ).toBe(true);
    expect(
      ScopedAuthorization.allows(
        subject,
        PermissionName.of("attendance.view"),
        { ...target, departmentId: sibling.id },
        tree,
      ),
    ).toBe(false);
    expect(
      ScopedAuthorization.allows(
        subject,
        PermissionName.of("attendance.view"),
        { tenantId: t, employeeId: other },
        tree,
      ),
    ).toBe(false);
  });
  it("ロールを足すと複数部署の和になり、全社権限でもテナント境界を越えない", () => {
    const subject = {
      tenantId: t,
      employeeId: me,
      roles: [ScopedRole.approver(root.id, false), ScopedRole.approver(sibling.id, false)],
    };
    for (const dept of [root, sibling])
      expect(
        ScopedAuthorization.allows(
          subject,
          PermissionName.of("attendance.view"),
          { tenantId: t, employeeId: other, departmentId: dept.id },
          tree,
        ),
      ).toBe(true);
    expect(() =>
      ScopedAuthorization.require(
        { ...subject, roles: [ScopedRole.builtIn("admin")] },
        PermissionName.of("attendance.view"),
        { tenantId: newTenant(), employeeId: other },
        tree,
      ),
    ).toThrow(/forbidden/);
  });
  it("本人の閲覧・申請・打刻を保持し、他人の打刻や自身の権限変更は許さない", () => {
    const subject = { tenantId: t, employeeId: me, roles: [ScopedRole.builtIn("advisor")] };
    for (const key of ["attendance.view", "attendance.request.submit", "attendance.punch", "leave.view"])
      expect(ScopedAuthorization.allows(subject, PermissionName.of(key), { tenantId: t, employeeId: me }, tree)).toBe(
        true,
      );
    const admin = { ...subject, roles: [ScopedRole.builtIn("admin")] };
    expect(
      ScopedAuthorization.allows(
        admin,
        PermissionName.of("attendance.punch"),
        { tenantId: t, employeeId: other },
        tree,
      ),
    ).toBe(false);
    expect(
      ScopedAuthorization.allows(admin, PermissionName.of("member.manage"), { tenantId: t, employeeId: me }, tree),
    ).toBe(false);
    expect(() => PermissionName.of("unknown")).toThrow(/invalid_permission/);
    expect(() => ScopedRole.of(RoleName.of("空"), [])).toThrow(/invalid_role_grants/);
    expect(AccessScope.self().departmentId).toBeNull();
  });
  it("部署の木は複数テナント・同じIDの重複・存在しない親を拒否する", () => {
    const props = {
      id: child.id,
      tenantId: newTenant(),
      name: child.name,
      parentId: root.id,
      closedAt: null,
      version: child.version,
      createdAt: time(1),
      updatedAt: time(1),
    };
    expect(() => DepartmentTree.of([root, Department.reconstitute(props)])).toThrow(/department_tenant_mismatch/);
    expect(() => DepartmentTree.of([root, root])).toThrow(/duplicate_department/);
    expect(() => DepartmentTree.of([child])).toThrow(/department_parent_missing/);
  });
});
describe("所属の権限変更", () => {
  const create = () => {
    const e = newEmployee();
    return Membership.create({
      id: MembershipId.of(crypto.randomUUID()),
      tenantId: e.tenantId,
      userId: UserId.of(crypto.randomUUID()),
      kind: MembershipKind.of("employee"),
      employeeId: e.id,
      roles: RoleSet.of(["member"]),
      createdAt: time(1),
    });
  };
  it("自身の変更を拒否し、他の管理者による変更を監査イベントにする", () => {
    const m = create();
    expect(() => m.changeRoles(RoleSet.of(["admin"]), m.userId, time(2))).toThrow(/self_role_change/);
    m.changeRoles(RoleSet.of(["hr"]), UserId.of(crypto.randomUUID()), time(3));
    expect(m.roles.keys).toEqual(["hr"]);
    expect(m.pullEvents().map((e) => e.type.value)).toEqual(["membership.change_roles"]);
  });
  it("外部所属と従業員IDの組み合わせを検証する", () => {
    const m = create();
    expect(() =>
      Membership.reconstitute({
        id: m.id,
        tenantId: m.tenantId,
        userId: m.userId,
        kind: MembershipKind.of("external"),
        employeeId: m.employeeId,
        roles: m.roles,
        createdAt: m.createdAt,
      }),
    ).toThrow(/invalid_membership_employee/);
  });
});
