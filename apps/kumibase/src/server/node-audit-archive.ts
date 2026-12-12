import { constants } from "node:fs";
import { link, lstat, open, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";

import { hashArchiveText, MAX_BATCH_BYTES, MAX_CHECKPOINT_BYTES } from "./audit-archive-format.ts";
import { createAuditArchive, type AuditArchiveBucket } from "./audit-archive.ts";
import { ensurePrivateDirectory, privateDirectoryPath } from "./node-log-store.ts";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const BATCH = new RegExp(`^audit/v1/${UUID}/[0-9]{20}-[0-9]{20}-[0-9a-f]{64}\\.jsonl$`);
const CHECKPOINT = new RegExp(`^audit-checkpoints/v1/${UUID}\\.json$`);
const missing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

/** A dedicated local directory, with one application process per directory. Never pruned by runtime retention. */
export async function createFileAuditBucket(directory: string): Promise<AuditArchiveBucket> {
  const root = privateDirectoryPath(directory);
  await ensurePrivateDirectory(root);
  let tail = Promise.resolve();
  const pathFor = async (key: string, create: boolean) => {
    if (!BATCH.test(key) && !CHECKPOINT.test(key)) throw new Error("invalid_archive_key");
    const pieces = key.split("/");
    let parent = root;
    for (const part of pieces.slice(0, -1)) {
      parent = join(parent, part);
      if (create) await ensurePrivateDirectory(parent);
      else {
        try {
          const info = await lstat(parent);
          if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("unsafe_archive_directory");
        } catch (error) {
          if (!missing(error)) throw error;
        }
      }
    }
    return join(root, key);
  };
  const read = async (key: string) => {
    const path = await pathFor(key, false);
    let file;
    try {
      file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
    try {
      const info = await file.stat();
      if (!info.isFile()) throw new Error("unsafe_archive_file");
      const maximum = BATCH.test(key) ? MAX_BATCH_BYTES : MAX_CHECKPOINT_BYTES;
      if (info.size > maximum) throw new Error("archive_object_too_large");
      const buffer = Buffer.alloc(maximum + 1);
      let used = 0;
      while (used < buffer.byteLength) {
        const { bytesRead } = await file.read(buffer, used, buffer.byteLength - used, used);
        if (!bytesRead) break;
        used += bytesRead;
      }
      if (used > maximum) throw new Error("archive_object_too_large");
      const body = new TextDecoder("utf8", { fatal: true }).decode(buffer.subarray(0, used));
      return { size: Buffer.byteLength(body), etag: await hashArchiveText(body), body: new Response(body).body! };
    } finally {
      await file.close();
    }
  };
  return {
    get: read,
    put(key, body, options) {
      const work = tail.then(async () => {
        const batch = BATCH.test(key),
          maximum = batch ? MAX_BATCH_BYTES : MAX_CHECKPOINT_BYTES;
        if (Buffer.byteLength(body) > maximum) throw new Error("archive_object_too_large");
        if (batch && options.onlyIf.etagDoesNotMatch !== "*") throw new Error("immutable_archive_required");
        const path = await pathFor(key, true),
          current = await read(key);
        if (options.onlyIf.etagDoesNotMatch === "*" && current) {
          await current.body.cancel();
          return null;
        }
        if (options.onlyIf.etagMatches !== undefined && current?.etag !== options.onlyIf.etagMatches) {
          await current?.body.cancel();
          return null;
        }
        if (options.onlyIf.etagMatches === undefined && options.onlyIf.etagDoesNotMatch !== "*")
          throw new Error("conditional_archive_write_required");
        await current?.body.cancel();
        const temporary = join(dirname(path), `.pending-${crypto.randomUUID()}`);
        const file = await open(temporary, "wx", 0o600);
        try {
          try {
            await file.writeFile(body, "utf8");
            await file.sync();
          } finally {
            await file.close();
          }
          if (batch || options.onlyIf.etagDoesNotMatch === "*") {
            try {
              await link(temporary, path);
            } catch (error) {
              if (error instanceof Error && "code" in error && error.code === "EEXIST") return null;
              throw error;
            }
          } else await rename(temporary, path);
          const parent = await open(dirname(path), "r");
          try {
            await parent.sync();
          } finally {
            await parent.close();
          }
          return { etag: await hashArchiveText(body) };
        } finally {
          // An orphan private temporary is never referenced by a checkpoint.
          // Preserve the original commit failure if cleanup also fails.
          await unlink(temporary).catch(() => undefined);
        }
      });
      tail = work.then(
        () => undefined,
        () => undefined,
      );
      return work;
    },
  };
}
export async function createFileAuditArchive(directory: string) {
  return createAuditArchive(await createFileAuditBucket(directory));
}
