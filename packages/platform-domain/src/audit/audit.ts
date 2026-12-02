import { ValidationError } from "../shared/errors.ts";
import type { DomainEvent } from "../shared/events.ts";
import { sha256Hex } from "../shared/sha256.ts";
import {
  type AuditAction,
  AuditData,
  type AuditRecordId,
  type AuditSubject,
  ChainSequence,
  Sha256Hex,
  type TenantId,
  type Timestamp,
  type UserId,
  requireUuid,
} from "../shared/values.ts";

/**
 * 監査記録(ADR-0006)。ドメインイベントから作り、業務の変更と同じ作業単位で追記する。
 * 封印処理が、追記された順にハッシュチェーン(seq・prevHash・hash)を付ける。
 */
export type AuditSeal = { seq: ChainSequence; prevHash: Sha256Hex; hash: Sha256Hex };

export type AuditRecord = {
  id: AuditRecordId;
  tenantId: TenantId;
  occurredAt: Timestamp;
  actorUserId: UserId | null;
  action: AuditAction;
  subject: AuditSubject;
  data: AuditData;
  seal: AuditSeal | null;
};

export type NewAuditRecord = Omit<AuditRecord, "id" | "seal">;

/** チェーンの先頭。seq は封印した件数、hash は最後に封印した記録のハッシュ(まだ無ければ GENESIS) */
export type AuditHead = { seq: ChainSequence; hash: Sha256Hex };

export type AuditContext = { requestId: string; ip: string | null; delegatedBy?: UserId };

export function auditRecordFromEvent(
  tenantId: TenantId,
  actorUserId: UserId | null,
  event: DomainEvent,
  context?: AuditContext,
): NewAuditRecord {
  if (["auditRequestId", "auditIp", "auditDelegatedBy"].some((key) => Object.hasOwn(event.data.value, key)))
    throw new ValidationError("reserved_audit_context_key");
  return {
    tenantId,
    occurredAt: event.occurredAt,
    actorUserId,
    action: event.type,
    subject: event.subject,
    data: context
      ? AuditData.of({
          ...event.data.value,
          auditRequestId: requireUuid(context.requestId, "request_id"),
          auditIp: context.ip === null ? null : context.ip.slice(0, 64),
          auditDelegatedBy: context.delegatedBy?.value ?? null,
        })
      : event.data,
  };
}

/** チェーンのハッシュ(ドメインサービス) */
export async function auditHash(
  record: Pick<AuditRecord, "tenantId" | "occurredAt" | "actorUserId" | "action" | "subject" | "data">,
  seq: ChainSequence,
  prevHash: Sha256Hex,
): Promise<Sha256Hex> {
  const text = JSON.stringify([
    record.tenantId.value,
    seq.value,
    prevHash.value,
    record.occurredAt.value,
    record.actorUserId?.value ?? null,
    record.action.value,
    record.subject.value,
    record.data.value,
  ]);
  return Sha256Hex.of(await sha256Hex(text));
}

export type AuditVerification = { ok: boolean; sealed: number; unsealed: number; brokenAt?: number };

/** 封印済みのチェーンを先頭から検証する(ドメインサービス) */
export async function verifyAuditRecords(
  sealed: readonly AuditRecord[],
  unsealed: number,
  head: AuditHead | null,
): Promise<AuditVerification> {
  let prev = Sha256Hex.GENESIS;
  let seq = ChainSequence.start();
  for (const r of sealed) {
    seq = seq.next();
    if (
      !r.seal ||
      !r.seal.seq.equals(seq) ||
      !r.seal.prevHash.equals(prev) ||
      !r.seal.hash.equals(await auditHash(r, seq, prev))
    ) {
      return { ok: false, sealed: sealed.length, unsealed, brokenAt: r.seal?.seq.value ?? seq.value };
    }
    prev = r.seal.hash;
  }
  if (!head || !head.seq.equals(seq) || !head.hash.equals(prev))
    return { ok: false, sealed: sealed.length, unsealed, brokenAt: sealed.length };
  return { ok: true, sealed: sealed.length, unsealed };
}

export interface AuditRepository {
  /** テナントのチェーンを始める */
  startChain(tenantId: TenantId): void;
  append(record: NewAuditRecord): void;
  readHead(tenantId: TenantId): Promise<AuditHead | null>;
  /** 未封印の記録を、追記された順に */
  listUnsealed(tenantId: TenantId, limit: number): Promise<AuditRecord[]>;
  /** 封印済みの記録を、seq の順に */
  listSealed(tenantId: TenantId): Promise<AuditRecord[]>;
  /** Bounded sealed-only keyset page for external archives; never loads the complete chain. */
  listSealedAfter(tenantId: TenantId, after: number, limit: number): Promise<AuditRecord[]>;
  listPage(tenantId: TenantId, after: number, limit: number): Promise<AuditRecord[]>;
  latestForSubject(
    tenantId: TenantId,
    subject: AuditSubject,
    actions: readonly AuditAction[],
  ): Promise<AuditRecord | null>;
  countUnsealed(tenantId: TenantId): Promise<number>;
  /** 未封印の記録に封印を付ける。すでに封印済みなら commit が競合になる */
  seal(tenantId: TenantId, recordId: AuditRecordId, seal: AuditSeal): void;
  /** 先頭が from のときだけ to に進める。封印処理が同時に走っても一方だけが成功する */
  advanceHead(tenantId: TenantId, from: AuditHead, to: AuditHead): void;
}
