import { lstat, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as P from "@kumibase/platform-domain";
import { afterEach, expect, it } from "vitest";

import { auditCheckpointKey, MAX_BATCH_BYTES, parseAuditCheckpoint, verifyAuditBatch } from "./audit-archive-format.ts";
import { createFileAuditArchive, createFileAuditBucket } from "./node-audit-archive.ts";

const directories: string[] = [];
const temporary = async () => {
  const dir = await mkdtemp(join(tmpdir(), "kumibase-file-audit-"));
  directories.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function source(count: number) {
  const tenantId = P.TenantId.of(crypto.randomUUID()),
    records: P.AuditRecord[] = [];
  let seq = P.ChainSequence.start(),
    previous = P.Sha256Hex.GENESIS;
  for (let index = 0; index < count; index++) {
    const event = P.auditRecordFromEvent(tenantId, null, {
      type: P.AuditAction.of("test.record"),
      subject: P.AuditSubject.ref("tenant", tenantId),
      occurredAt: P.Timestamp.of(100),
      data: P.AuditData.of({ index }),
    });
    seq = seq.next();
    const hash = await P.auditHash(event, seq, previous);
    records.push({ ...event, id: P.AuditRecordId.of(index + 1), seal: { seq, prevHash: previous, hash } });
    previous = hash;
  }
  return {
    tenantId,
    audit: {
      readHead: async () => ({ seq, hash: previous }),
      listSealedAfter: async (_tenant: P.TenantId, after: number, limit: number) =>
        records.filter((record) => record.seal!.seq.value > after).slice(0, limit),
    },
  };
}
it("archives sealed batches durably, resumes from a verified checkpoint and preserves bytes on replay", async () => {
  const root = await temporary(),
    input = await source(205),
    archive = await createFileAuditArchive(root);
  expect(await archive(input)).toEqual({ archived: 100, seq: 100, pending: true });
  const checkpointPath = join(root, auditCheckpointKey(input.tenantId.value));
  const first = JSON.parse(await readFile(checkpointPath, "utf8")),
    original = await readFile(join(root, first.lastObjectKey), "utf8");
  const resumed = await createFileAuditArchive(root);
  expect(await resumed(input)).toEqual({ archived: 100, seq: 200, pending: true });
  expect(await resumed(input)).toEqual({ archived: 5, seq: 205, pending: false });
  expect(await resumed(input)).toEqual({ archived: 0, seq: 205, pending: false });
  expect(await readFile(join(root, first.lastObjectKey), "utf8")).toBe(original);
  const checkpoint = parseAuditCheckpoint(JSON.parse(await readFile(checkpointPath, "utf8")), input.tenantId.value);
  await verifyAuditBatch(
    await readFile(join(root, checkpoint.lastObjectKey!), "utf8"),
    checkpoint.lastObjectKey!,
    checkpoint,
  );
  expect((await lstat(checkpointPath)).mode & 0o777).toBe(0o600);
  expect((await lstat(join(root, first.lastObjectKey))).mode & 0o777).toBe(0o600);
  expect(
    (await readdir(join(root, "audit/v1", input.tenantId.value))).filter((name) => name.endsWith(".jsonl")),
  ).toHaveLength(3);
});
it("serializes conditional checkpoint writes for overlapping maintenance in one process", async () => {
  const root = await temporary(),
    input = await source(150),
    archive = await createFileAuditArchive(root);
  const results = await Promise.all(Array.from({ length: 4 }, () => archive(input)));
  expect(results.reduce((sum, result) => sum + result.archived, 0)).toBe(100);
  expect(await archive(input)).toEqual({ archived: 50, seq: 150, pending: false });
  expect(await archive(input)).toEqual({ archived: 0, seq: 150, pending: false });
});
it("refuses stale checkpoint CAS and immutable-batch overwrites", async () => {
  const root = await temporary(),
    bucket = await createFileAuditBucket(root),
    input = await source(1),
    key = auditCheckpointKey(input.tenantId.value);
  const first = await bucket.put(key, "{}", { onlyIf: { etagDoesNotMatch: "*" } });
  expect(first).not.toBeNull();
  expect(await bucket.put(key, '{"changed":true}', { onlyIf: { etagMatches: "stale" } })).toBeNull();
  expect(await readFile(join(root, key), "utf8")).toBe("{}");
  await expect(
    bucket.put(
      `audit/v1/${input.tenantId.value}/${"1".padStart(20, "0")}-${"1".padStart(20, "0")}-${"a".repeat(64)}.jsonl`,
      "{}",
      { onlyIf: { etagMatches: first!.etag } },
    ),
  ).rejects.toThrow("immutable_archive_required");
});
it("rejects traversal, oversized objects and symbolic-link roots", async () => {
  const root = await temporary(),
    bucket = await createFileAuditBucket(root),
    input = await source(1);
  await expect(bucket.get("../../private")).rejects.toThrow("invalid_archive_key");
  await expect(
    bucket.put(auditCheckpointKey(input.tenantId.value), "x".repeat(MAX_BATCH_BYTES + 1), {
      onlyIf: { etagDoesNotMatch: "*" },
    }),
  ).rejects.toThrow("archive_object_too_large");
  const alias = root + "-alias";
  await symlink(root, alias);
  try {
    await expect(createFileAuditBucket(alias)).rejects.toThrow("unsafe_log_directory");
  } finally {
    await rm(alias);
  }
});
it("detects tampered archive bytes and a restored DB behind its checkpoint without rewriting evidence", async () => {
  const root = await temporary(),
    input = await source(3),
    archive = await createFileAuditArchive(root);
  await archive(input);
  const checkpointPath = join(root, auditCheckpointKey(input.tenantId.value)),
    saved = await readFile(checkpointPath, "utf8"),
    checkpoint = JSON.parse(saved);
  const path = join(root, checkpoint.lastObjectKey),
    original = await readFile(path, "utf8");
  await writeFile(path, original.replace('"index":0', '"index":9'));
  await expect(archive(input)).rejects.toThrow(/audit_archive_/);
  expect(await readFile(checkpointPath, "utf8")).toBe(saved);
  await writeFile(path, original);
  await expect(
    archive({
      ...input,
      audit: { ...input.audit, readHead: async () => ({ seq: P.ChainSequence.start(), hash: P.Sha256Hex.GENESIS }) },
    }),
  ).rejects.toThrow(/audit_archive_/);
  expect(await readFile(checkpointPath, "utf8")).toBe(saved);
});
