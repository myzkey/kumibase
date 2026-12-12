import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import Database from "better-sqlite3";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";

let buildDirectory: string;
const appDirectory = resolve(import.meta.dirname, "../..");
beforeAll(async () => {
  buildDirectory = await mkdtemp(join(tmpdir(), "kumibase-node-process-"));
  await symlink(join(appDirectory, "node_modules"), join(buildDirectory, "node_modules"), "dir");
  await build({
    entryPoints: [join(appDirectory, "src/entry-node.ts")],
    outfile: join(buildDirectory, "dist/node/server.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node26",
    external: ["better-sqlite3", "pg", "pg-native"],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    logLevel: "silent",
  });
  for (const dialect of ["sqlite", "postgres"])
    await cp(
      resolve(appDirectory, `../../packages/db-${dialect}/migrations`),
      join(buildDirectory, "dist/migrations", dialect === "postgres" ? "pg" : dialect),
      { recursive: true },
    );
  await mkdir(join(buildDirectory, "dist/client"), { recursive: true });
  await writeFile(join(buildDirectory, "dist/client/index.html"), "<html>fixture</html>");
}, 30_000);
afterAll(async () => {
  await rm(buildDirectory, { recursive: true, force: true });
});
async function start(extra: NodeJS.ProcessEnv = {}) {
  const directory = await mkdtemp(join(tmpdir(), "kumibase-node-data-"));
  const output: string[] = [];
  const child = spawn(process.execPath, [join(buildDirectory, "dist/node/server.mjs")], {
    cwd: directory,
    env: {
      ...process.env,
      NODE_PATH: join(appDirectory, "node_modules"),
      NODE_ENV: "production",
      PORT: "0",
      DATABASE_URL: `file:${join(directory, "app.db")}`,
      BETTER_AUTH_SECRET: "private-auth-secret-01234567890123456789",
      KUMIBASE_PERSONNEL_KEY: "A".repeat(43),
      KUMIBASE_SETUP_TOKEN: "",
      KUMIBASE_SETUP_TOKEN_FILE: join(directory, "setup-token"),
      KUMIBASE_LOG_DIR: join(directory, "runtime"),
      KUMIBASE_AUDIT_ARCHIVE_DIR: join(directory, "archive"),
      KUMIBASE_BASE_URL: "http://localhost",
      ...extra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => output.push(String(chunk)));
  child.stderr.on("data", (chunk) => output.push(String(chunk)));
  const ended = new Promise<number | null>((done) => child.once("exit", (code) => done(code)));
  const events = () => {
    const lines = output.join("").split("\n");
    lines.pop();
    return lines.filter(Boolean).map((line) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(output.join(""), { cause: error });
      }
    });
  };
  return { child, ended, directory, output, events };
}
async function stop(child: ChildProcess, ended: Promise<number | null>) {
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  return ended;
}
it("runs the real Node server with private bootstrap, request/error identity, local audit archiving and a drained SIGTERM shutdown", async () => {
  const running = await start();
  try {
    await expect
      .poll(() => running.events().find((event) => event.event === "server_started")?.port, { timeout: 15_000 })
      .toBeTypeOf("number");
    const port = running.events().find((event) => event.event === "server_started").port,
      base = `http://127.0.0.1:${port}`;
    const token = (await readFile(join(running.directory, "setup-token"), "utf8")).trim();
    const setup = await fetch(base + "/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        setupToken: token,
        tenantName: "private-company-name",
        adminEmail: "private-admin@example.test",
      }),
    });
    expect(setup.status, JSON.stringify({ response: await setup.clone().text(), events: running.events() })).toBe(201);
    const invitation = await setup.json();
    const accepted = await fetch(base + "/api/invitations/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: invitation.invitationToken,
        name: "private-admin-name",
        password: "private-admin-password-123456",
      }),
    });
    expect(accepted.status).toBe(201);
    const identity = await accepted.json();
    const cookie = accepted.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    expect(cookie).not.toBe("");
    const created = await fetch(base + "/api/employees", {
      method: "POST",
      headers: { cookie, origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ employeeCode: "LOG001", name: "private-employee-name", hireDate: "2026-01-01" }),
    });
    expect(created.status).toBe(201);
    // Fault injection changes only this disposable database. The real HTTP
    // handler must correlate the exception without printing SQL or identifiers.
    const db = new Database(join(running.directory, "app.db"));
    const audit = db
      .prepare("SELECT data FROM audit_events WHERE action = 'employee.register' ORDER BY id DESC LIMIT 1")
      .get() as { data: string };
    expect(JSON.parse(audit.data).auditRequestId).toBe(created.headers.get("x-request-id"));
    db.exec("ALTER TABLE employees RENAME TO missing_test_employees");
    db.close();
    const failed = await fetch(base + "/api/employees?token=private-query-token", { headers: { cookie } });
    expect(failed.status).toBe(500);
    const problem = await failed.json();
    const requestId = failed.headers.get("x-request-id");
    await expect
      .poll(() => running.events().find((event) => event.event === "http" && event.executionId === requestId), {
        timeout: 5000,
      })
      .toMatchObject({ correlationId: problem.instance, status: 500 });
    expect(
      running.events().find((event) => event.event === "http_exception" && event.executionId === requestId),
    ).toMatchObject({ correlationId: problem.instance, errorFingerprint: expect.any(String) });
    const checkpointPath = join(running.directory, "archive/audit-checkpoints/v1", identity.tenantId + ".json");
    await expect
      .poll(
        async () => {
          try {
            return JSON.parse(await readFile(checkpointPath, "utf8")).seq;
          } catch {
            return 0;
          }
        },
        { timeout: 70_000, interval: 500 },
      )
      .toBeGreaterThan(0);
    expect(await stop(running.child, running.ended)).toBe(0);
    expect(running.events().some((event) => event.event === "shutdown_finished")).toBe(true);
    const files = await readdir(join(running.directory, "runtime"));
    const saved = (
      await Promise.all(files.map((name) => readFile(join(running.directory, "runtime", name), "utf8")))
    ).join("");
    expect(saved).toContain('"event":"shutdown_finished"');
    expect(saved).not.toMatch(/private-company|private-admin|private-query|missing_test_employees|ALTER TABLE|Bearer/);
    for (const secret of [token, invitation.invitationToken, identity.tenantId, "private-auth-secret"]) {
      expect(saved).not.toContain(secret);
      expect(running.output.join("")).not.toContain(secret);
    }
    expect(
      saved
        .split("\n")
        .filter(Boolean)
        .every((line) => JSON.parse(line).schemaVersion === 1),
    ).toBe(true);
  } finally {
    await stop(running.child, running.ended);
    await rm(running.directory, { recursive: true, force: true });
  }
}, 100_000);
it("exits with a safe structured startup error for invalid logging configuration", async () => {
  const running = await start({ KUMIBASE_LOG_MAX_BYTES: "private-invalid-number" });
  try {
    expect(await running.ended).toBe(1);
    expect(running.events()).toEqual([
      expect.objectContaining({ event: "startup_failed", errorCodes: ["invalid_log_configuration"], level: "error" }),
    ]);
    expect(running.output.join("")).not.toContain("private-invalid-number");
  } finally {
    await stop(running.child, running.ended);
    await rm(running.directory, { recursive: true, force: true });
  }
});

it.each(["uncaughtException", "unhandledRejection"] as const)(
  "drains and exits safely after %s without printing the raw exception",
  async (kind) => {
    const injection = join(buildDirectory, `fatal-${kind}.mjs`);
    await writeFile(
      injection,
      `process.on('SIGUSR2', () => { ${kind === "uncaughtException" ? "throw new Error('private-fatal-credential');" : "void Promise.reject(new Error('private-fatal-credential'));"} });`,
    );
    const running = await start({ NODE_OPTIONS: `--import=${pathToFileURL(injection).href}` });
    try {
      await expect
        .poll(() => running.events().some((event) => event.event === "server_started"), { timeout: 15_000 })
        .toBe(true);
      running.child.kill("SIGUSR2");
      expect(await running.ended).toBe(1);
      expect(running.events()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ event: "process_failed", level: "error", errorFingerprint: expect.any(String) }),
        ]),
      );
      expect(running.output.join("")).not.toContain("private-fatal-credential");
      const logs = (
        await Promise.all(
          (await readdir(join(running.directory, "runtime"))).map((name) =>
            readFile(join(running.directory, "runtime", name), "utf8"),
          ),
        )
      ).join("");
      expect(logs).toContain('"event":"process_failed"');
      expect(logs).not.toContain("private-fatal-credential");
    } finally {
      await stop(running.child, running.ended);
      await rm(running.directory, { recursive: true, force: true });
    }
  },
);
