import * as P from "@kumibase/platform-domain";

import {
  MAX_RECORDS,
  MAX_BATCH_BYTES,
  MAX_CHECKPOINT_BYTES,
  archiveFailure,
  hashArchiveText,
  auditCheckpointKey,
  verifyAuditChain,
  parseAuditCheckpoint,
  initialAuditCheckpoint,
  verifyAuditBatch,
  encodeAuditBatch,
} from "./audit-archive-format.ts";

export type AuditArchiveSource = Pick<P.AuditRepository, "readHead" | "listSealedAfter">;
export type AuditArchiver = (input: {
  tenantId: P.TenantId;
  audit: AuditArchiveSource;
}) => Promise<{ archived: number; seq: number; pending: boolean }>;
type ArchiveObject = {
  size: number;
  etag: string;
  body: {
    cancel(): Promise<void>;
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
      cancel(): Promise<void>;
      releaseLock(): void;
    };
  };
};
/** Conditional object capability shared by R2 and the single-writer Node filesystem adapter. */
export type AuditArchiveBucket = {
  get(key: string): Promise<ArchiveObject | null>;
  put(
    key: string,
    body: string,
    options: {
      onlyIf: { etagMatches?: string; etagDoesNotMatch?: string };
      httpMetadata?: { contentType: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<{ etag: string } | null>;
};
async function textBounded(value: Pick<ArchiveObject, "size" | "body">, maximum: number): Promise<string> {
  if (!Number.isSafeInteger(value.size) || value.size < 0 || value.size > maximum) {
    await value.body.cancel();
    return archiveFailure("object_too_large");
  }
  const reader = value.body.getReader(),
    decoder = new TextDecoder("utf-8", { fatal: true }),
    parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      if (!item.value) return archiveFailure("invalid_stream");
      bytes += item.value.byteLength;
      if (bytes > maximum) {
        await reader.cancel();
        return archiveFailure("object_too_large");
      }
      parts.push(decoder.decode(new Uint8Array(item.value), { stream: true }));
    }
    parts.push(decoder.decode());
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
  return parts.join("");
}
async function createOnce(bucket: AuditArchiveBucket, key: string, body: string): Promise<void> {
  const existing = await bucket.get(key);
  if (existing) {
    if ((await textBounded(existing, MAX_BATCH_BYTES)) !== body) return archiveFailure("object_collision");
    return;
  }
  try {
    const result = await bucket.put(key, body, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/x-ndjson" },
      customMetadata: { sha256: await hashArchiveText(body) },
    });
    if (result) return;
  } catch {
    // BucketLock is evaluated before If-None-Match; an ambiguous/locked write may already exist.
    const written = await bucket.get(key);
    if (written && (await textBounded(written, MAX_BATCH_BYTES)) === body) return;
    return archiveFailure("batch_write_failed");
  }
  const written = await bucket.get(key);
  if (!written || (await textBounded(written, MAX_BATCH_BYTES)) !== body) return archiveFailure("object_collision");
}
/** One bounded sealed-only page per maintenance invocation; the store keeps durable cursor state. */
export function createAuditArchive(bucket: AuditArchiveBucket, options: { batchSize?: number } = {}): AuditArchiver {
  const limit = options.batchSize ?? MAX_RECORDS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RECORDS) return archiveFailure("invalid_page_limit");
  return async ({ tenantId, audit }) => {
    const tenant = tenantId.value,
      key = auditCheckpointKey(tenant),
      saved = await bucket.get(key);
    const cursor = saved
      ? parseAuditCheckpoint(JSON.parse(await textBounded(saved, MAX_CHECKPOINT_BYTES)), tenant)
      : initialAuditCheckpoint(tenant);
    const head = await audit.readHead(tenantId);
    if (!head || head.seq.value < cursor.seq) return archiveFailure("checkpoint_ahead");
    if (cursor.seq > 0) {
      const stored = await bucket.get(cursor.lastObjectKey!);
      if (!stored) return archiveFailure("checkpoint_object_missing");
      await verifyAuditBatch(await textBounded(stored, MAX_BATCH_BYTES), cursor.lastObjectKey!, cursor);
      const [anchor] = await audit.listSealedAfter(tenantId, cursor.seq - 1, 1);
      if (
        anchor?.seal?.seq.value !== cursor.seq ||
        anchor.seal.hash.value !== cursor.hash ||
        (await P.auditHash(anchor, anchor.seal.seq, anchor.seal.prevHash)).value !== cursor.hash
      )
        return archiveFailure("checkpoint_source_mismatch");
    }
    const records = await audit.listSealedAfter(tenantId, cursor.seq, limit);
    if (records.length > limit) return archiveFailure("page_limit_exceeded");
    if (!records.length) {
      if (head.seq.value !== cursor.seq || head.hash.value !== cursor.hash) return archiveFailure("source_gap");
      return { archived: 0, seq: cursor.seq, pending: false };
    }
    const last = cursor.seq + records.length,
      lastHash = await verifyAuditChain(records, tenant, cursor.seq, cursor.hash),
      currentHead = await audit.readHead(tenantId);
    if (
      !currentHead ||
      currentHead.seq.value < last ||
      (currentHead.seq.value === last && currentHead.hash.value !== lastHash)
    )
      return archiveFailure("source_head_mismatch");
    const { body, objectKey, next } = await encodeAuditBatch(records, cursor, lastHash);
    await createOnce(bucket, objectKey, body);
    const advanced = await bucket.put(key, JSON.stringify(next), {
      onlyIf: saved ? { etagMatches: saved.etag } : { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json" },
    });
    return advanced
      ? { archived: records.length, seq: last, pending: currentHead.seq.value > last }
      : { archived: 0, seq: cursor.seq, pending: true };
  };
}

export const createR2AuditArchive = createAuditArchive;
