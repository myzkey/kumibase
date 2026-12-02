import type { AuditAction, AuditData, AuditSubject, Timestamp } from "./values.ts";

/**
 * ドメインイベント。集約が状態を変えたときに発行し、アプリケーション層が監査ログなどに使う。
 * data には個人を特定できる情報(氏名・メールアドレス)を入れない。ID で参照する(ADR-0006)。
 */
export type DomainEvent = {
  type: AuditAction;
  /** 対象("employee:<id>" など) */
  subject: AuditSubject;
  occurredAt: Timestamp;
  data: AuditData;
};

/** 集約の基底。発行したイベントを溜め、アプリケーション層が取り出す */
export abstract class AggregateRoot {
  #events: DomainEvent[] = [];

  protected record(event: DomainEvent): void {
    this.#events.push(event);
  }

  /** 溜まったイベントを取り出して空にする */
  pullEvents(): DomainEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }
}
