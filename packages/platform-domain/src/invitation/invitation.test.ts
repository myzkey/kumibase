import { describe, expect, it } from "vitest";

import { RoleSet } from "../access/access.ts";
import { NotFoundError } from "../shared/errors.ts";
import {
  Duration,
  EmailAddress,
  EmployeeId,
  InvitationId,
  InvitationKind,
  InvitationToken,
  MembershipId,
  TenantId,
  Timestamp,
  TokenHash,
  UserId,
} from "../shared/values.ts";
import { Invitation } from "./invitation.ts";

const id = () => crypto.randomUUID();

async function issue(kind: "employee" | "external" | "bootstrap_admin" = "employee") {
  return Invitation.issue({
    id: InvitationId.of(id()),
    tenantId: TenantId.of(id()),
    email: EmailAddress.of("taro@example.com"),
    kind: InvitationKind.of(kind),
    employeeId: kind === "employee" ? EmployeeId.of(id()) : null,
    roles: RoleSet.of(["member"]),
    tokenHash: await TokenHash.digest(InvitationToken.generate()),
    now: Timestamp.of(1000),
    validFor: Duration.ofSeconds(100),
  });
}
const acceptBy = (inv: Invitation, email: string, now: number) =>
  inv.accept({
    userId: UserId.of(id()),
    email: EmailAddress.of(email),
    membershipId: MembershipId.of(id()),
    now: Timestamp.of(now),
  });

describe("招待", () => {
  it("期限内・未受諾・宛先が一致するときだけ受諾でき、招待どおりの所属が生まれる", async () => {
    const inv = await issue();
    const m = acceptBy(inv, "TARO@example.com", 1099);
    expect(m.tenantId.equals(inv.tenantId)).toBe(true);
    expect(m.employeeId?.equals(inv.employeeId!)).toBe(true);
    expect(m.kind.value).toBe("employee");
    expect(inv.acceptedAt?.value).toBe(1099);
    expect(inv.pullEvents().map((e) => e.type.value)).toEqual(["invitation.issue", "invitation.accept"]);
  });

  it("期限ちょうど・受諾済み・宛先違いは受諾できない(理由を区別せず NotFoundError)", async () => {
    const expired = await issue();
    expect(() => acceptBy(expired, "taro@example.com", 1100)).toThrow(NotFoundError);
    const once = await issue();
    acceptBy(once, "taro@example.com", 1001);
    expect(() => acceptBy(once, "taro@example.com", 1002)).toThrow(NotFoundError);
    const other = await issue();
    expect(() => acceptBy(other, "jiro@example.com", 1001)).toThrow(NotFoundError);
  });

  it("外部の利用者への招待は external の所属に、初期管理者の招待は従業員の所属になる", async () => {
    expect(acceptBy(await issue("external"), "taro@example.com", 1001).kind.value).toBe("external");
    expect(acceptBy(await issue("bootstrap_admin"), "taro@example.com", 1001).kind.value).toBe("employee");
  });

  it("イベントに氏名・メールアドレスを入れない", async () => {
    const inv = await issue();
    acceptBy(inv, "taro@example.com", 1001);
    expect(JSON.stringify(inv.pullEvents())).not.toContain("example.com");
  });
});
