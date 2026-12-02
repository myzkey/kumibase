import { describe, expect, it } from "vitest";

import { ForbiddenError, ValidationError } from "../shared/errors.ts";
import { EmployeeId } from "../shared/values.ts";
import { authorize, RoleSet } from "./access.ts";

describe("認可", () => {
  const me = EmployeeId.of(crypto.randomUUID());
  const other = EmployeeId.of(crypto.randomUUID());

  it("ロールの集合は同梱のロールに限り、重複を除いて並べる", () => {
    expect([...RoleSet.of(["member", "admin", "member"]).keys]).toEqual(["admin", "member"]);
    expect(() => RoleSet.of([])).toThrow(ValidationError);
    expect(() => RoleSet.of(["root"])).toThrow(ValidationError);
  });

  it("複数のロールの権限は和をとり、広い範囲が勝つ", () => {
    const grants = RoleSet.of(["member", "hr"]).grants();
    expect(grants.get("member.view")).toBe("tenant");
    expect(grants.get("member.manage")).toBe("tenant");
    expect(grants.get("audit.view")).toBeUndefined();
  });

  it("self の範囲は本人の従業員だけ。従業員と結び付いていなければ誰も対象にならない", () => {
    const member = { roles: RoleSet.of(["member"]), employeeId: me };
    expect(authorize(member, "member.view", { employeeId: me })).toBe("self");
    expect(() => authorize(member, "member.view", { employeeId: other })).toThrow(ForbiddenError);
    expect(() =>
      authorize({ roles: RoleSet.of(["member"]), employeeId: null }, "member.view", { employeeId: me }),
    ).toThrow(ForbiddenError);
    expect(() => authorize(member, "member.manage")).toThrow(ForbiddenError);
  });

  it("tenant の範囲はテナントの誰でも対象にできる", () => {
    expect(authorize({ roles: RoleSet.of(["advisor"]), employeeId: null }, "member.view", { employeeId: other })).toBe(
      "tenant",
    );
  });
  it("従業員本人の打刻は業務ロールで取り上げられず、本人以外の打刻には広がらない", () => {
    for (const role of ["admin", "hr", "advisor", "member"]) {
      const subject = { roles: RoleSet.of([role]), employeeId: me };
      expect(authorize(subject, "attendance.punch", { employeeId: me })).toBe("self");
      expect(authorize(subject, "attendance.request.submit", { employeeId: me })).toBe("self");
      expect(authorize(subject, "leave.view", { employeeId: me })).toBe(
        role === "hr" || role === "admin" ? "tenant" : "self",
      );
      expect(() => authorize(subject, "attendance.punch", { employeeId: other })).toThrow(
        /permission attendance.punch is required/,
      );
    }
    expect(() =>
      authorize({ roles: RoleSet.of(["advisor"]), employeeId: null }, "attendance.punch", { employeeId: me }),
    ).toThrow(/permission attendance.punch is required/);
  });
});
