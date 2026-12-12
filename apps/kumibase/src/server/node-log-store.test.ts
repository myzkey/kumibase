import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { createNodeLogStore, nodeLogOptions } from "./node-log-store.ts";
import { localSetupToken } from "./node-setup-token.ts";

const directories: string[] = [];
const temporary = async () => {
  const dir = await mkdtemp(join(tmpdir(), "kumibase-logs-"));
  directories.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const options = (directory: string) => ({ directory, maxBytes: 4096, maxFiles: 3, retentionDays: 30 });
const records = async (directory: string) => {
  const files = (await readdir(directory)).filter((name) => name.endsWith(".jsonl")).toSorted();
  return {
    files,
    entries: (await Promise.all(files.map((name) => readFile(join(directory, name), "utf8"))))
      .join("")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  };
};
it("keeps complete concurrent JSON lines with private directory/file permissions", async () => {
  const dir = await temporary(),
    store = (await createNodeLogStore({ ...options(dir), maxFiles: 20 }))!;
  await Promise.all(
    Array.from({ length: 100 }, (_, index) => store.write(JSON.stringify({ index, value: "あいうえお" }))),
  );
  await store.close();
  const saved = await records(dir);
  expect(saved.entries.map((entry) => entry.index)).toEqual(Array.from({ length: 100 }, (_, index) => index));
  expect((await lstat(dir)).mode & 0o777).toBe(0o700);
  for (const name of saved.files) expect((await lstat(join(dir, name))).mode & 0o777).toBe(0o600);
});
it("rotates by UTF-8 byte size, caps file count and preserves newest records even in the same millisecond", async () => {
  const dir = await temporary(),
    store = (await createNodeLogStore(options(dir), () => Date.UTC(2026, 11, 7)))!;
  for (let index = 0; index < 20; index++) await store.write(JSON.stringify({ index, value: "あ".repeat(500) }));
  await store.close();
  const saved = await records(dir);
  expect(saved.files).toHaveLength(3);
  expect(saved.entries.map((entry) => entry.index)).toEqual([14, 15, 16, 17, 18, 19]);
  for (const name of saved.files) expect((await lstat(join(dir, name))).size).toBeLessThanOrEqual(4096);
});
it("expires old runtime files after restart without deleting audit archives or unrelated files", async () => {
  const dir = await temporary();
  let now = Date.UTC(2026, 0, 1);
  const first = (await createNodeLogStore(options(dir), () => now))!;
  await first.write('{"index":1}');
  await first.close();
  await mkdir(join(dir, "audit"));
  await writeFile(join(dir, "audit", "original.jsonl"), "audit-original");
  await writeFile(join(dir, "operator-note.txt"), "keep");
  now += 31 * 86400_000;
  const second = (await createNodeLogStore(options(dir), () => now))!;
  await second.write('{"index":2}');
  await second.close();
  expect((await records(dir)).entries).toEqual([{ index: 2 }]);
  expect(await readFile(join(dir, "audit", "original.jsonl"), "utf8")).toBe("audit-original");
  expect(await readFile(join(dir, "operator-note.txt"), "utf8")).toBe("keep");
});
it("rolls over at UTC midnight and rejects multiline, oversized and post-close writes", async () => {
  const dir = await temporary();
  let now = Date.UTC(2026, 11, 7, 23, 59, 59);
  const store = (await createNodeLogStore(options(dir), () => now))!;
  await store.write('{"day":7}');
  now += 2000;
  await store.write('{"day":8}');
  await expect(store.write("a\nb")).rejects.toThrow("invalid_log_record");
  await expect(store.write("x".repeat(4097))).rejects.toThrow("invalid_log_record");
  await store.close();
  await expect(store.write("{}")).rejects.toThrow("log_store_closed");
  expect((await records(dir)).files.map((name) => name.slice(8, 18))).toEqual(["2026-12-07", "2026-12-08"]);
});

it("recovers on the next record after the active file is removed by an operator", async () => {
  const directory = await temporary(),
    store = (await createNodeLogStore(options(directory)))!;
  await store.write('{"index":1}');
  const [name] = (await records(directory)).files;
  await rm(join(directory, name!));
  await expect(store.write('{"index":2}')).rejects.toThrow(/ENOENT/);
  await store.write('{"index":3}');
  await store.close();
  expect((await records(directory)).entries).toEqual([{ index: 3 }]);
});
it("refuses symlink destinations and world-readable directories without changing permissions", async () => {
  const dir = await temporary(),
    target = join(dir, "target"),
    shortcut = join(dir, "shortcut");
  await mkdir(target, { mode: 0o700 });
  await symlink(target, shortcut);
  await expect(createNodeLogStore(options(shortcut))).rejects.toThrow("unsafe_log_directory");
  await chmod(target, 0o755);
  await expect(createNodeLogStore(options(target))).rejects.toThrow("unsafe_log_directory");
  expect((await lstat(target)).mode & 0o777).toBe(0o755);
});
it.each(["0", "-1", "NaN", "Infinity", "1.5", "10000000"])("rejects invalid retention %s", (value) => {
  expect(() => nodeLogOptions({ KUMIBASE_LOG_RETENTION_DAYS: value })).toThrow("invalid_log_configuration");
});
it("supports stdout-only mode and validates explicit absolute storage paths and bounds", async () => {
  expect(await createNodeLogStore(nodeLogOptions({ KUMIBASE_LOG_DIR: "stdout" }))).toBeUndefined();
  expect(() => nodeLogOptions({ KUMIBASE_LOG_DIR: "./logs" })).toThrow("invalid_log_directory");
  expect(() => nodeLogOptions({ KUMIBASE_LOG_DIR: "/" })).toThrow("invalid_log_directory");
  expect(() => nodeLogOptions({ KUMIBASE_LOG_MAX_BYTES: "4095" })).toThrow("invalid_log_configuration");
  expect(() => nodeLogOptions({ KUMIBASE_LOG_MAX_FILES: "0" })).toThrow("invalid_log_configuration");
});

it("bounds queued records instead of growing the file-write backlog without limit", async () => {
  const directory = await temporary(),
    store = (await createNodeLogStore({ ...options(directory), maxFiles: 20 }))!;
  const results = await Promise.allSettled(
    Array.from({ length: 1050 }, (_, index) => store.write(JSON.stringify({ index }))),
  );
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1024);
  const rejected = results.filter((result) => result.status === "rejected");
  expect(rejected).toHaveLength(26);
  expect(rejected.every((result) => result.reason instanceof Error && result.reason.message === "log_queue_full")).toBe(
    true,
  );
  await store.close();
}, 30_000);

it("saves and reuses an automatically generated bootstrap credential in a private file", async () => {
  const dir = await temporary(),
    path = join(dir, "setup-token"),
    token = await localSetupToken(path);
  expect(await localSetupToken(path)).toBe(token);
  expect(await readFile(path, "utf8")).toBe(token + "\n");
  expect((await lstat(path)).mode & 0o777).toBe(0o600);
  await chmod(path, 0o644);
  await expect(localSetupToken(path)).rejects.toThrow("unsafe_setup_token_file");
});
it("rejects a symlink bootstrap credential instead of reading outside its path", async () => {
  const dir = await temporary(),
    target = join(dir, "secret"),
    path = join(dir, "setup-token");
  await writeFile(target, "private-external-data");
  await symlink(target, path);
  await expect(localSetupToken(path)).rejects.toThrow(/ELOOP|symbolic link/i);
  expect(await readFile(target, "utf8")).toBe("private-external-data");
});
