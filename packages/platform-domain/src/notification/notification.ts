import { ForbiddenError, ValidationError } from "../shared/errors.ts";
import { AggregateRoot } from "../shared/events.ts";
import {
  AuditAction,
  AuditData,
  AuditSubject,
  LIMITS,
  requireText,
  requireUuid,
  StringValue,
  type TenantId,
  type Timestamp,
  type UserId,
} from "../shared/values.ts";

export class NotificationId extends StringValue {
  declare private readonly brand: "NotificationId";
  static of(value: string): NotificationId {
    return new NotificationId(requireUuid(value, "notification_id"));
  }
}
/** モジュール名を含む分類。共通基盤が勤怠などの業務モジュールに依存しない。 */
export class NotificationCategory extends StringValue {
  declare private readonly brand: "NotificationCategory";
  static of(value: string): NotificationCategory {
    const v = requireText(value, "notification_category", LIMITS.notificationCategory.max);
    if (!/^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/.test(v)) throw new ValidationError("invalid_notification_category");
    return new NotificationCategory(v);
  }
}
export class NotificationDedupeKey extends StringValue {
  declare private readonly brand: "NotificationDedupeKey";
  static of(value: string): NotificationDedupeKey {
    const v = requireText(value, "notification_dedupe_key", LIMITS.notificationDedupeKey.max);
    if (!/^[A-Za-z0-9._:-]+$/.test(v)) throw new ValidationError("invalid_notification_dedupe_key");
    return new NotificationDedupeKey(v);
  }
}
/** 表示文や個人情報を保存せず、翻訳可能な出来事と参照先だけを保持する。 */
export class NotificationPayload {
  private constructor(
    readonly action: AuditAction,
    readonly subject: AuditSubject,
  ) {}
  static of(action: AuditAction, subject: AuditSubject): NotificationPayload {
    return new NotificationPayload(action, subject);
  }
  toJSON(): { action: string; subject: string } {
    return { action: this.action.value, subject: this.subject.value };
  }
}
export type NotificationProps = {
  id: NotificationId;
  tenantId: TenantId;
  userId: UserId;
  category: NotificationCategory;
  payload: NotificationPayload;
  dedupeKey: NotificationDedupeKey;
  createdAt: Timestamp;
  readAt: Timestamp | null;
};
export class Notification extends AggregateRoot {
  private constructor(private props: NotificationProps) {
    super();
  }
  static deliver(input: Omit<NotificationProps, "readAt">): Notification {
    const notification = new Notification({ ...input, readAt: null });
    notification.event("notification.deliver", input.createdAt);
    return notification;
  }
  static reconstitute(props: NotificationProps): Notification {
    if (props.readAt && props.readAt.value < props.createdAt.value)
      throw new ValidationError("notification_read_before_creation");
    return new Notification({ ...props });
  }
  /** 本人のみ。既読の再実行は元の日時を保持する。 */
  markRead(by: UserId, now: Timestamp): void {
    if (!by.equals(this.props.userId)) throw new ForbiddenError("notification_not_recipient");
    if (now.value < this.props.createdAt.value) throw new ValidationError("notification_read_before_creation");
    if (this.props.readAt === null) {
      this.props = { ...this.props, readAt: now };
      this.event("notification.read", now);
    }
  }
  private event(action: string, now: Timestamp): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("notification", this.props.id),
      occurredAt: now,
      data: AuditData.of({}),
    });
  }
  get id(): NotificationId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get category(): NotificationCategory {
    return this.props.category;
  }
  get payload(): NotificationPayload {
    return this.props.payload;
  }
  get dedupeKey(): NotificationDedupeKey {
    return this.props.dedupeKey;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
  get readAt(): Timestamp | null {
    return this.props.readAt;
  }
}
export interface NotificationRepository {
  findById(tenantId: TenantId, id: NotificationId): Promise<Notification | null>;
  listByRecipient(tenantId: TenantId, userId: UserId): Promise<Notification[]>;
  /** (tenantId, userId, dedupeKey) で一意。同じ出来事を複数人へ届けられる。 */
  add(notification: Notification): void;
  markRead(notification: Notification): void;
}
