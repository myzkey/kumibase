import { readFile } from "node:fs/promises";

import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { createPlatform } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createR2AuditArchive, type AuditArchiveBucket, type AuditArchiveSource } from "./audit-archive.ts";
import { tokenHashVerifier } from "./token-verifier.ts";
let mf: Miniflare;
let bucket: AuditArchiveBucket;
beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default{fetch(){return new Response('')}}",
    r2Buckets: ["LOGS"],
  });
  bucket = await mf.getR2Bucket("LOGS");
});
afterAll(async () => mf?.dispose());
async function fixture(count: number) {
  const db = openSqlite(":memory:");
  db.migrate();
  const tenantId = P.TenantId.of(crypto.randomUUID()),
    uow = createSqlUnitOfWorkFactory(db.executor);
  db.client
    .prepare("INSERT INTO tenants(id,name,enterprise_size,created_at) VALUES (?,'archive test','sme',100)")
    .run(tenantId.value);
  const tx = uow.begin();
  tx.audit.startChain(tenantId);
  for (let index = 1; index <= count; index++)
    tx.audit.append(
      P.auditRecordFromEvent(tenantId, null, {
        type: P.AuditAction.of("test.record"),
        subject: P.AuditSubject.ref("tenant", tenantId),
        occurredAt: P.Timestamp.of(100),
        data: P.AuditData.of({ index }),
      }),
    );
  await tx.commit();
  const platform = createPlatform({
    tokenHashes: tokenHashVerifier,
    uow,
    clock: { now: () => 100 },
    ids: { next: () => crypto.randomUUID() },
    auth: {
      async createPasswordUser() {
        return { userId: crypto.randomUUID() };
      },
    },
    mail: { configured: false, async send() {} },
    config: { baseUrl: "http://localhost", tenancy: "multi", setupTokenHash: null },
  });
  await platform.audit.seal(tenantId.value);
  return { db, uow, platform, tenantId, audit: uow.begin().audit };
}
const checkpoint = (tenant: P.TenantId) => `audit-checkpoints/v1/${tenant.value}.json`;
const read = async (key: string) => {
  const value = await (await mf.getR2Bucket("LOGS")).get(key);
  if (!value) return null;
  return value.text();
};
it("既存v1アーカイブのJSONLをbyte単位で保持する", async () => {
  const tenantId = P.TenantId.of("11111111-1111-4111-8111-111111111111");
  const event = P.auditRecordFromEvent(tenantId, null, {
    type: P.AuditAction.of("test.record"),
    subject: P.AuditSubject.ref("tenant", tenantId),
    occurredAt: P.Timestamp.of(100),
    data: P.AuditData.of({ index: 1 }),
  });
  const seq = P.ChainSequence.start().next(),
    prevHash = P.Sha256Hex.GENESIS;
  const hash = await P.auditHash(event, seq, prevHash);
  const record: P.AuditRecord = { ...event, id: P.AuditRecordId.of(1), seal: { seq, prevHash, hash } };
  const archive = createR2AuditArchive(bucket);
  await expect(
    archive({
      tenantId,
      audit: {
        readHead: async () => ({ seq, hash }),
        listSealedAfter: async (_tenant, after) => (after < 1 ? [record] : []),
      },
    }),
  ).resolves.toEqual({ archived: 1, seq: 1, pending: false });
  const stored = JSON.parse((await read(checkpoint(tenantId)))!);
  expect(await read(stored.lastObjectKey)).toBe(
    await readFile(new URL("./testing/audit-v1.jsonl", import.meta.url), "utf8"),
  );
});
it("封印済みだけを最大100行ずつ永続化し、再開とbounded SQLを守る", async () => {
  const f = await fixture(205),
    calls: { after: number; limit: number }[] = [];
  try {
    const pending = f.uow.begin();
    pending.audit.append(
      P.auditRecordFromEvent(f.tenantId, null, {
        type: P.AuditAction.of("test.pending"),
        subject: P.AuditSubject.ref("tenant", f.tenantId),
        occurredAt: P.Timestamp.of(101),
        data: P.AuditData.of({ pending: true }),
      }),
    );
    await pending.commit();
    const audit: AuditArchiveSource = {
      readHead: (t) => f.audit.readHead(t),
      listSealedAfter: async (t, after, limit) => {
        calls.push({ after, limit });
        return f.audit.listSealedAfter(t, after, limit);
      },
    };
    const archive = createR2AuditArchive(bucket);
    expect(await archive({ tenantId: f.tenantId, audit })).toEqual({ archived: 100, seq: 100, pending: true });
    expect(await archive({ tenantId: f.tenantId, audit })).toEqual({ archived: 100, seq: 200, pending: true });
    expect(await archive({ tenantId: f.tenantId, audit })).toEqual({ archived: 5, seq: 205, pending: false });
    expect(await archive({ tenantId: f.tenantId, audit })).toEqual({ archived: 0, seq: 205, pending: false });
    const cursor = JSON.parse((await read(checkpoint(f.tenantId)))!);
    const text = (await read(cursor.lastObjectKey))!,
      lines = text.trimEnd().split("\n");
    expect(lines).toHaveLength(6);
    expect(JSON.parse(lines[0]!)).toMatchObject({ firstSeq: 201, lastSeq: 205, count: 5 });
    expect(text).not.toContain('"pending":true');
    expect(calls.every((call) => call.limit <= 100)).toBe(true);
    expect(await f.audit.countUnsealed(f.tenantId)).toBe(1);
  } finally {
    f.db.close();
  }
});
it("batch失敗ではcursorを作らず、checkpoint失敗後は同じobjectを完全一致で再利用する", async () => {
  const f = await fixture(3);
  let failBatch = true,
    failCheckpoint = true;
  try {
    const fault: AuditArchiveBucket = {
      get: (key) => bucket.get(key),
      put: (key, body, options) => {
        if (key.startsWith("audit/") && failBatch) {
          failBatch = false;
          throw new Error("outage");
        }
        if (key.startsWith("audit-checkpoints/") && failCheckpoint) {
          failCheckpoint = false;
          throw new Error("outage");
        }
        return bucket.put(key, body, options);
      },
    };
    const archive = createR2AuditArchive(fault);
    await expect(archive(f)).rejects.toThrow("audit_archive_batch_write_failed");
    expect(await read(checkpoint(f.tenantId))).toBeNull();
    await expect(archive(f)).rejects.toThrow("outage");
    expect(await read(checkpoint(f.tenantId))).toBeNull();
    expect(await archive(f)).toMatchObject({ archived: 3, seq: 3, pending: false });
    expect(await archive(f)).toMatchObject({ archived: 0, seq: 3 });
  } finally {
    f.db.close();
  }
});
it("checkpointの型/version/tenant/seq/hashを黙って先頭扱いせず拒否する", async () => {
  const f = await fixture(1);
  try {
    const archive = createR2AuditArchive(bucket),
      key = checkpoint(f.tenantId);
    for (const value of [
      {},
      null,
      {
        format: "kumibase.audit-checkpoint",
        version: 2,
        tenantId: f.tenantId.value,
        seq: 0,
        hash: P.Sha256Hex.GENESIS.value,
        lastObjectKey: null,
      },
      {
        format: "kumibase.audit-checkpoint",
        version: 1,
        tenantId: f.tenantId.value,
        seq: 0,
        hash: "f".repeat(64),
        lastObjectKey: null,
      },
    ]) {
      const stored = await bucket.get(key);
      await bucket.put(key, JSON.stringify(value), {
        onlyIf: stored ? { etagMatches: stored.etag } : { etagDoesNotMatch: "*" },
      });
      await expect(archive(f)).rejects.toThrow(/audit_archive/);
    }
  } finally {
    f.db.close();
  }
});
it("既存keyの異なる内容を上書きせず、sourceやcheckpoint参照batchの改変も検出する", async () => {
  const f = await fixture(2);
  try {
    const archive = createR2AuditArchive(bucket);
    await archive(f);
    const cursor = JSON.parse((await read(checkpoint(f.tenantId)))!),
      object = await bucket.get(cursor.lastObjectKey);
    const before = (await read(cursor.lastObjectKey))!;
    await bucket.put(cursor.lastObjectKey, before.replace('"index":1', '"index":9'), {
      onlyIf: { etagMatches: object!.etag },
    });
    await expect(archive(f)).rejects.toThrow(/audit_archive/);
    const changed = await bucket.get(cursor.lastObjectKey);
    await bucket.put(cursor.lastObjectKey, before, { onlyIf: { etagMatches: changed!.etag } });
    f.db.client.exec("DROP TRIGGER audit_events_seal_only");
    f.db.client.prepare("UPDATE audit_events SET data='{}' WHERE seq=2").run();
    await expect(archive(f)).rejects.toThrow("audit_archive_checkpoint_source_mismatch");
  } finally {
    f.db.close();
  }
});
it("並行Cronのbatch長が異なってもcursor CASが後退せず、後続に欠落を作らない", async () => {
  const f = await fixture(6);
  try {
    const result = await Promise.all([
      createR2AuditArchive(bucket, { batchSize: 2 })(f),
      createR2AuditArchive(bucket, { batchSize: 4 })(f),
    ]);
    expect(result.filter((r) => r.archived > 0)).toHaveLength(1);
    const prior = JSON.parse((await read(checkpoint(f.tenantId)))!);
    await createR2AuditArchive(bucket)(f);
    const after = JSON.parse((await read(checkpoint(f.tenantId)))!);
    expect(after.seq).toBe(6);
    expect(after.seq).toBeGreaterThanOrEqual(prior.seq);
    expect(await createR2AuditArchive(bucket)(f)).toMatchObject({ archived: 0, seq: 6 });
  } finally {
    f.db.close();
  }
});

it("checkpoint先行・別tenant・参照object欠落は保存位置を変更せず拒否する", async () => {
  const f = await fixture(1);
  try {
    const head = (await f.audit.readHead(f.tenantId))!,
      objectKey = `audit/v1/${f.tenantId.value}/${"1".padStart(20, "0")}-${"1".padStart(20, "0")}-${head.hash.value}.jsonl`;
    const base = {
      format: "kumibase.audit-checkpoint",
      version: 1,
      tenantId: f.tenantId.value,
      seq: 1,
      hash: head.hash.value,
      lastObjectKey: objectKey,
    };
    for (const [cursor, code] of [
      [{ ...base, seq: 2 }, "checkpoint_ahead"],
      [{ ...base, tenantId: crypto.randomUUID() }, "invalid_checkpoint"],
      [base, "checkpoint_object_missing"],
    ] as const) {
      const key = checkpoint(f.tenantId),
        old = await bucket.get(key),
        text = JSON.stringify(cursor);
      await bucket.put(key, text, { onlyIf: old ? { etagMatches: old.etag } : { etagDoesNotMatch: "*" } });
      await expect(createR2AuditArchive(bucket)(f)).rejects.toThrow(`audit_archive_${code}`);
      expect(await read(key)).toBe(text);
    }
  } finally {
    f.db.close();
  }
});
it("既存同key異内容のcollisionを上書きせず、lock409の曖昧成功は一致本文で再確認する", async () => {
  const f = await fixture(1),
    g = await fixture(1);
  try {
    const head = (await f.audit.readHead(f.tenantId))!,
      key = `audit/v1/${f.tenantId.value}/${"1".padStart(20, "0")}-${"1".padStart(20, "0")}-${head.hash.value}.jsonl`;
    await bucket.put(key, "corrupt-existing-body", { onlyIf: { etagDoesNotMatch: "*" } });
    await expect(createR2AuditArchive(bucket)(f)).rejects.toThrow("audit_archive_object_collision");
    expect(await read(key)).toBe("corrupt-existing-body");
    expect(await read(checkpoint(f.tenantId))).toBeNull();
    let locked = false;
    const lockRace: AuditArchiveBucket = {
      get: (name) => bucket.get(name),
      put: async (name, body, options) => {
        const result = await bucket.put(name, body, options);
        if (name.startsWith("audit/") && !locked) {
          locked = true;
          throw new Error("ObjectLockedByBucketPolicy");
        }
        return result;
      },
    };
    expect(await createR2AuditArchive(lockRace)(g)).toMatchObject({ archived: 1, seq: 1, pending: false });
    expect(locked).toBe(true);
  } finally {
    f.db.close();
    g.db.close();
  }
});
it("不正batch上限と巨大checkpointを読み切らず拒否する", async () => {
  const f = await fixture(1);
  try {
    for (const batchSize of [0, 101, 1.5])
      expect(() => createR2AuditArchive(bucket, { batchSize })).toThrow("audit_archive_invalid_page_limit");
    await bucket.put(checkpoint(f.tenantId), " ".repeat(4097), { onlyIf: { etagDoesNotMatch: "*" } });
    await expect(createR2AuditArchive(bucket)(f)).rejects.toThrow("audit_archive_object_too_large");
  } finally {
    f.db.close();
  }
});
