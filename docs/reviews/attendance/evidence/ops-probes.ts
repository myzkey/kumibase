import { d1Executor } from "../../../../packages/db-sqlite/src/d1.ts";
import { openSqlite } from "../../../../packages/db-sqlite/src/node.ts";
// レビュー専用。業務DBや外部サービスに接続しない。
import * as P from "../../../../packages/platform-domain/src/index.ts";

const log = (...parts: unknown[]) =>
  process.stdout.write(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" ") + "\n");
const uid = () => crypto.randomUUID();
const now = P.Timestamp.of(1000);
const invitation = P.Invitation.issue({
  id: P.InvitationId.of(uid()),
  tenantId: P.TenantId.of(uid()),
  email: P.EmailAddress.of("review@example.invalid"),
  kind: P.InvitationKind.of("bootstrap_admin"),
  employeeId: null,
  roles: P.RoleSet.of(["admin"]),
  tokenHash: await P.TokenHash.digest(P.InvitationToken.generate()),
  now,
  validFor: P.Duration.ofSeconds(100),
});
try {
  invitation.accept({
    userId: P.UserId.of(uid()),
    email: invitation.email,
    membershipId: P.MembershipId.of(uid()),
    now: P.Timestamp.of(1001),
  });
  log("OPS-001 resolved at recheck: bootstrap membership created");
} catch (e) {
  log(
    "OPS-001",
    e instanceof P.DomainError ? e.code : String(e),
    "in-memory acceptedAt=",
    invitation.acceptedAt?.value,
  );
}

// ADR-0004の「実行部で別テナントを拒否」の検査。
// 意図的にtenant predicateを付けないSQLで、追加防御層そのものを検証する。
const sqlite = openSqlite(":memory:");
sqlite.client.exec("CREATE TABLE review_scope(tenant_id TEXT); INSERT INTO review_scope VALUES ('tenant-B')");
log("OPS-006 sqlite", await sqlite.executor.read({ tenantId: "tenant-A" }, "SELECT * FROM review_scope", []));
sqlite.close();
let delegated = false;
const statement = {
  bind() {
    return this;
  },
  async all() {
    delegated = true;
    return { results: [{ tenant_id: "tenant-B" }] };
  },
};
const d1 = d1Executor({
  prepare() {
    return statement;
  },
  async batch() {
    return [];
  },
});
log(
  "OPS-006 D1 (mock boundary only)",
  await d1.read({ tenantId: "tenant-A" }, "SELECT * FROM review_scope", []),
  "delegated=",
  delegated,
);
