import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, unlink } from "node:fs/promises";
import { isAbsolute, join, parse, resolve } from "node:path";

import { MAX_RUNTIME_LOG_BYTES } from "./runtime-log.ts";

export type NodeLogOptions = { directory?: string; maxBytes: number; maxFiles: number; retentionDays: number };
const integer = (value: string | undefined, fallback: number, min: number, max: number) => {
  const result = value === undefined ? fallback : /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(result) || result < min || result > max) throw new Error("invalid_log_configuration");
  return result;
};
export function nodeLogOptions(env: NodeJS.ProcessEnv): NodeLogOptions {
  const directory = env.KUMIBASE_LOG_DIR;
  return {
    ...(directory && directory !== "stdout" ? { directory: privateDirectoryPath(directory) } : {}),
    maxBytes: integer(env.KUMIBASE_LOG_MAX_BYTES, 10 * 1024 * 1024, MAX_RUNTIME_LOG_BYTES, 1024 ** 3),
    maxFiles: integer(env.KUMIBASE_LOG_MAX_FILES, 10, 1, 1000),
    retentionDays: integer(env.KUMIBASE_LOG_RETENTION_DAYS, 30, 1, 3650),
  };
}
export function privateDirectoryPath(directory: string): string {
  if (!isAbsolute(directory) || resolve(directory) === parse(directory).root) throw new Error("invalid_log_directory");
  return resolve(directory);
}
export async function ensurePrivateDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0)
    throw new Error("unsafe_log_directory");
}
const NAME = /^runtime-(\d{4}-\d{2}-\d{2})-(\d{13})-[0-9a-f-]{36}\.jsonl$/;

/** One writer per private directory; replicas must use different directories. */
export async function createNodeLogStore(options: NodeLogOptions, now: () => number = Date.now) {
  const directory = options.directory;
  if (!directory) return undefined;
  await ensurePrivateDirectory(directory);
  let current: { name: string; date: string; bytes: number; createdAt: number } | null = null;
  let lastTimestamp = 0;
  let tail = Promise.resolve(),
    pending = 0,
    closed = false;
  const prune = async () => {
    const cutoff = now() - options.retentionDays * 86400_000;
    if (current && current.createdAt < cutoff) current = null;
    const files: { name: string; timestamp: number; bytes: number }[] = [];
    for (const name of await readdir(directory)) {
      const match = NAME.exec(name);
      if (!match) continue;
      const info = await lstat(join(directory, name));
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new Error("unsafe_log_file");
      const timestamp = Number(match[2]);
      lastTimestamp = Math.max(lastTimestamp, timestamp);
      if (name !== current?.name && timestamp < cutoff) await unlink(join(directory, name));
      else files.push({ name, timestamp, bytes: info.size });
    }
    files.sort((a, b) => a.timestamp - b.timestamp || a.name.localeCompare(b.name));
    let bytes = files.reduce((sum, file) => sum + file.bytes, 0),
      count = files.length;
    for (const file of files) {
      if (count <= options.maxFiles && bytes <= options.maxFiles * options.maxBytes) break;
      if (file.name === current?.name) continue;
      await unlink(join(directory, file.name));
      count--;
      bytes -= file.bytes;
    }
  };
  await prune();
  return {
    write(line: string): Promise<void> {
      const bytes = Buffer.byteLength(line + "\n");
      if (closed) return Promise.reject(new Error("log_store_closed"));
      if (pending >= 1024) return Promise.reject(new Error("log_queue_full"));
      if (bytes > MAX_RUNTIME_LOG_BYTES + 1 || bytes > options.maxBytes || /[\r\n]/.test(line))
        return Promise.reject(new Error("invalid_log_record"));
      pending++;
      const work = tail.then(async () => {
        const timestamp = now(),
          date = new Date(timestamp).toISOString().slice(0, 10);
        const rotate = !current || current.date !== date || current.bytes + bytes > options.maxBytes;
        if (rotate) {
          const createdAt = Math.max(timestamp, lastTimestamp + 1);
          lastTimestamp = createdAt;
          const name = `runtime-${date}-${String(createdAt).padStart(13, "0")}-${crypto.randomUUID()}.jsonl`;
          const file = await open(join(directory, name), "wx", 0o600);
          await file.close();
          current = { name, date, bytes: 0, createdAt };
        }
        let file;
        try {
          file = await open(
            join(directory, current!.name),
            constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW,
          );
        } catch (error) {
          current = null;
          throw error;
        }
        try {
          const info = await file.stat();
          if (!info.isFile() || info.nlink !== 1) throw new Error("unsafe_log_file");
          await file.appendFile(line + "\n", "utf8");
          await file.sync();
          current!.bytes += bytes;
        } catch (error) {
          current = null;
          throw error;
        } finally {
          await file.close();
        }
        if (rotate) await prune();
      });
      tail = work.catch(() => undefined);
      void work.then(
        () => {
          pending--;
        },
        () => {
          pending--;
        },
      );
      return work;
    },
    async flush() {
      await tail;
    },
    async cleanup() {
      if (closed) return;
      const work = tail.then(prune);
      tail = work.catch(() => undefined);
      await work;
    },
    async close() {
      closed = true;
      await tail;
    },
  };
}
