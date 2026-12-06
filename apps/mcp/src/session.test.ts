import { mkdtemp, rm, chmod, stat, writeFile, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { McpFailure, errorMessage, messages } from "./messages.ts";
import { baseUrl, pinnedSession, readSession, validateSession, writeSession } from "./session.ts";
import { exampleSession } from "./test-helpers.ts";
const directories: string[] = [];
async function temporary() {
  const directory = await mkdtemp(join(tmpdir(), "kumibase-mcp-"));
  directories.push(directory);
  return join(directory, "session.mcp-session.json");
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("MCP session boundaries", () => {
  it.each(["https://example.test", "http://127.0.0.1:18793", "http://localhost:18793", "http://[::1]:18793"])(
    "accepts an explicit safe origin %s",
    (url) => expect(baseUrl(url)).toBe(new URL(url).origin),
  );
  it.each([
    "http://example.test",
    "http://localhost.example.test",
    "file:///etc/passwd",
    "https://user:password@example.test",
    "https://example.test/path",
    "https://example.test/?token=secret",
    "https://example.test/#secret",
    "http://0.0.0.0:18793",
    "http://127.0.0.1:0",
    "not-a-url",
  ])("rejects unsafe or ambiguous origins %s", (url) => expect(() => baseUrl(url)).toThrow(McpFailure));
  it("checks session expiry, origin, cookie name and header injection", () => {
    const session = exampleSession();
    expect(validateSession(session)).toEqual(session);
    for (const cookie of [
      "kumibase.session_token=abc; other=secret",
      "kumibase.session_token=abc\r\nx-evil: 1",
      "different.session_token=abc",
      "kumibase.session_token=",
    ])
      expect(() => validateSession({ ...session, cookie })).toThrow("credential_invalid");
    expect(() => validateSession({ ...session, expiresAt: Date.now() - 1 })).toThrow("session_expired");
    expect(() => validateSession({ ...session, baseUrl: "https://example.test" })).toThrow("credential_invalid");
  });
  it("writes a private file atomically and reloads renewed sessions", async () => {
    const path = await temporary(),
      session = exampleSession();
    await writeSession(path, session);
    expect((await stat(path)).mode & 0o077).toBe(0);
    const provider = pinnedSession(path, session);
    await writeSession(path, { ...session, cookie: "kumibase.session_token=renewed.signature" });
    expect((await provider()).cookie).toBe("kumibase.session_token=renewed.signature");
    await writeSession(path, { ...session, tenantId: "33333333-3333-4333-8333-333333333333" });
    await expect(provider()).rejects.toThrow("identity_changed");
  });
  it("does not overwrite an unrelated file", async () => {
    const path = await temporary();
    await writeFile(path, '{"unrelated":true}', { mode: 0o600 });
    await expect(writeSession(path, exampleSession())).rejects.toThrow("credential_invalid");
  });
  it.skipIf(process.platform === "win32")("rejects readable credentials and symlinks", async () => {
    const path = await temporary();
    await writeSession(path, exampleSession());
    await chmod(path, 0o644);
    await expect(readSession(path)).rejects.toThrow("credential_permissions");
    await chmod(path, 0o600);
    const link = path + ".link";
    await symlink(path, link);
    await expect(readSession(link)).rejects.toThrow("credential_invalid");
    const directory = join(path + ".directory");
    await mkdir(directory, { mode: 0o777 });
    await chmod(directory, 0o777);
    await expect(writeSession(join(directory, "credentials.mcp-session.json"), exampleSession())).rejects.toThrow(
      "credential_permissions",
    );
  });
  it("keeps catalogs aligned and never prints exception or credential contents", () => {
    expect(Object.keys(messages.ja).toSorted()).toEqual(Object.keys(messages.en).toSorted());
    for (const language of ["ja", "en"] as const) {
      const publicError = errorMessage(new Error("password=very-private cookie=private"), language);
      expect(JSON.stringify(publicError)).not.toContain("private");
      expect(errorMessage(new McpFailure("forbidden", 403), language).code).toBe("forbidden");
    }
  });
});
