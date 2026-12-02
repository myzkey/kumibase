import { describe, expect, it } from "vitest";

import { AuditAction, AuditSubject, LIMITS, UserId } from "../shared/values.ts";
import { newEmployee, time } from "../test-helpers.ts";
import {
  Notification,
  NotificationCategory,
  NotificationDedupeKey,
  NotificationId,
  NotificationPayload,
} from "./notification.ts";
const create = () => {
  const e = newEmployee();
  return Notification.deliver({
    id: NotificationId.of(crypto.randomUUID()),
    tenantId: e.tenantId,
    userId: UserId.of(crypto.randomUUID()),
    category: NotificationCategory.of("attendance.request"),
    payload: NotificationPayload.of(AuditAction.of("request.approve"), AuditSubject.ref("employee", e.id)),
    dedupeKey: NotificationDedupeKey.of("request:approved:1"),
    createdAt: time(10),
  });
};
describe("通知", () => {
  it("本人だけが既読にでき、再実行は最初の既読日時を保持する", () => {
    const n = create();
    expect(() => n.markRead(UserId.of(crypto.randomUUID()), time(20))).toThrow(/notification_not_recipient/);
    n.markRead(n.userId, time(20));
    n.markRead(n.userId, time(30));
    expect(n.readAt?.value).toBe(20);
    expect(n.pullEvents().map((e) => e.type.value)).toEqual(["notification.deliver", "notification.read"]);
  });
  it("作成前の既読を拒否し、復元時にも日時を検査する", () => {
    const n = create();
    expect(() => n.markRead(n.userId, time(9))).toThrow(/notification_read_before_creation/);
    const props = {
      id: n.id,
      tenantId: n.tenantId,
      userId: n.userId,
      category: n.category,
      payload: n.payload,
      dedupeKey: n.dedupeKey,
      createdAt: n.createdAt,
      readAt: time(9),
    };
    expect(() => Notification.reconstitute(props)).toThrow(/notification_read_before_creation/);
    expect(Notification.reconstitute({ ...props, readAt: null }).pullEvents()).toEqual([]);
  });
  it("分類と重複防止キーの文字種とコードポイント上限を守る", () => {
    expect(NotificationDedupeKey.of("a".repeat(LIMITS.notificationDedupeKey.max)).value.length).toBe(
      LIMITS.notificationDedupeKey.max,
    );
    expect(() => NotificationDedupeKey.of("a".repeat(LIMITS.notificationDedupeKey.max + 1))).toThrow(
      /at most 200 characters/,
    );
    expect(() => NotificationCategory.of("<script>")).toThrow(/invalid_notification_category/);
    expect(() => NotificationDedupeKey.of("a b")).toThrow(/invalid_notification_dedupe_key/);
  });
  it("表示文・個人情報を複製せず参照と出来事だけを保持する", () => {
    const n = create();
    expect(n.payload.toJSON()).toEqual({ action: "request.approve", subject: expect.stringMatching(/^employee:/) });
    expect(JSON.stringify(n.pullEvents())).not.toContain("山田");
  });
});
