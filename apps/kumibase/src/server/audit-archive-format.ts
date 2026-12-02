import * as P from "@kumibase/platform-domain";

// Version-1 bytes and validation are independent of object storage and retry policy.
export const MAX_RECORDS = 100;
export const MAX_BATCH_BYTES = 4 * 1024 * 1024;
export const MAX_CHECKPOINT_BYTES = 4096;
export type AuditCheckpoint = {
  format: "kumibase.audit-checkpoint";
  version: 1;
  tenantId: string;
  seq: number;
  hash: string;
  lastObjectKey: string | null;
};
type AuditBatchHeader = {
  format: "kumibase.audit";
  version: 1;
  tenantId: string;
  firstSeq: number;
  lastSeq: number;
  previousHash: string;
  headHash: string;
  count: number;
  recordsSha256: string;
};
export const archiveFailure = (code: string): never => {
  throw new Error(`audit_archive_${code}`);
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return archiveFailure("invalid_object");
  return Object.fromEntries(Object.entries(value));
};
const string = (value: unknown): string => (typeof value === "string" ? value : archiveFailure("invalid_string"));
const integer = (value: unknown, min = 0): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min ? value : archiveFailure("invalid_integer");
export const hashArchiveText = async (value: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
const digest = (value: unknown) => P.Sha256Hex.of(string(value)).value;
export const auditBatchKey = (tenant: string, first: number, last: number, hash: string) =>
  `audit/v1/${tenant}/${String(first).padStart(20, "0")}-${String(last).padStart(20, "0")}-${hash}.jsonl`;
export const auditCheckpointKey = (tenant: string) => `audit-checkpoints/v1/${tenant}.json`;
const rowDto = (record: P.AuditRecord) => {
  if (!record.seal) return archiveFailure("unsealed_record");
  return {
    id: record.id.value,
    tenantId: record.tenantId.value,
    occurredAt: record.occurredAt.value,
    actorUserId: record.actorUserId?.value ?? null,
    action: record.action.value,
    subject: record.subject.value,
    data: record.data.value,
    seq: record.seal.seq.value,
    prevHash: record.seal.prevHash.value,
    hash: record.seal.hash.value,
  };
};
function restore(value: unknown): P.AuditRecord {
  const row = object(value);
  return {
    id: P.AuditRecordId.of(integer(row.id, 1)),
    tenantId: P.TenantId.of(string(row.tenantId)),
    occurredAt: P.Timestamp.of(integer(row.occurredAt)),
    actorUserId: row.actorUserId === null ? null : P.UserId.of(string(row.actorUserId)),
    action: P.AuditAction.of(string(row.action)),
    subject: P.AuditSubject.of(string(row.subject)),
    data: P.AuditData.of(row.data),
    seal: {
      seq: P.ChainSequence.of(integer(row.seq, 1)),
      prevHash: P.Sha256Hex.of(digest(row.prevHash)),
      hash: P.Sha256Hex.of(digest(row.hash)),
    },
  };
}
export async function verifyAuditChain(
  records: readonly P.AuditRecord[],
  tenant: string,
  after: number,
  previous: string,
): Promise<string> {
  let seq = after,
    hash = previous;
  for (const record of records) {
    if (
      record.tenantId.value !== tenant ||
      !record.seal ||
      record.seal.seq.value !== ++seq ||
      record.seal.prevHash.value !== hash ||
      record.seal.hash.value !== (await P.auditHash(record, record.seal.seq, record.seal.prevHash)).value
    )
      return archiveFailure("chain_mismatch");
    hash = record.seal.hash.value;
  }
  return hash;
}
export async function verifyAuditBatch(body: string, key: string, cursor: AuditCheckpoint): Promise<void> {
  const lines = body.split("\n");
  if (lines.pop() !== "" || lines.length < 2 || lines.length > MAX_RECORDS + 1)
    return archiveFailure("invalid_batch_lines");
  const header = object(JSON.parse(lines.shift()!)),
    records = lines.map((line) => restore(JSON.parse(line)));
  const first = integer(header.firstSeq, 1),
    last = integer(header.lastSeq, 1),
    previous = digest(header.previousHash),
    head = digest(header.headHash);
  if (
    header.format !== "kumibase.audit" ||
    header.version !== 1 ||
    header.tenantId !== cursor.tenantId ||
    header.count !== records.length ||
    last - first + 1 !== records.length ||
    last !== cursor.seq ||
    head !== cursor.hash ||
    key !== auditBatchKey(cursor.tenantId, first, last, head) ||
    digest(header.recordsSha256) !== (await hashArchiveText(lines.join("\n") + "\n")) ||
    (first === 1 && previous !== P.Sha256Hex.GENESIS.value)
  )
    return archiveFailure("checkpoint_object_mismatch");
  if ((await verifyAuditChain(records, cursor.tenantId, first - 1, previous)) !== head)
    return archiveFailure("checkpoint_object_mismatch");
}
export function parseAuditCheckpoint(raw: unknown, tenant: string): AuditCheckpoint {
  const value = object(raw),
    seq = integer(value.seq),
    hash = digest(value.hash);
  if (
    value.format !== "kumibase.audit-checkpoint" ||
    value.version !== 1 ||
    value.tenantId !== tenant ||
    Object.keys(value).toSorted().join(",") !== "format,hash,lastObjectKey,seq,tenantId,version"
  )
    return archiveFailure("invalid_checkpoint");
  const lastObjectKey = value.lastObjectKey === null ? null : string(value.lastObjectKey);
  if (
    seq === 0
      ? hash !== P.Sha256Hex.GENESIS.value || lastObjectKey !== null
      : lastObjectKey === null || !lastObjectKey.startsWith(`audit/v1/${tenant}/`)
  )
    return archiveFailure("invalid_checkpoint");
  return { format: "kumibase.audit-checkpoint", version: 1, tenantId: tenant, seq, hash, lastObjectKey };
}
export function initialAuditCheckpoint(tenant: string): AuditCheckpoint {
  return {
    format: "kumibase.audit-checkpoint",
    version: 1,
    tenantId: tenant,
    seq: 0,
    hash: P.Sha256Hex.GENESIS.value,
    lastObjectKey: null,
  };
}
export async function encodeAuditBatch(records: readonly P.AuditRecord[], cursor: AuditCheckpoint, lastHash: string) {
  const tenant = cursor.tenantId,
    last = cursor.seq + records.length;
  const rowText = records.map((record) => JSON.stringify(rowDto(record))).join("\n") + "\n";
  const header: AuditBatchHeader = {
    format: "kumibase.audit",
    version: 1,
    tenantId: tenant,
    firstSeq: cursor.seq + 1,
    lastSeq: last,
    previousHash: cursor.hash,
    headHash: lastHash,
    count: records.length,
    recordsSha256: await hashArchiveText(rowText),
  };
  const body = JSON.stringify(header) + "\n" + rowText;
  if (new TextEncoder().encode(body).byteLength > MAX_BATCH_BYTES) return archiveFailure("batch_too_large");
  const objectKey = auditBatchKey(tenant, header.firstSeq, last, lastHash);
  const next: AuditCheckpoint = {
    format: "kumibase.audit-checkpoint",
    version: 1,
    tenantId: tenant,
    seq: last,
    hash: lastHash,
    lastObjectKey: objectKey,
  };
  return { body, objectKey, next };
}
