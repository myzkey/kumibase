import { constants } from "node:fs";
import { mkdir, open, rename, unlink, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { z } from "zod";

import { McpFailure, type Language } from "./messages.ts";

export function baseUrl(value: string): string {
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      url.port === "0" ||
      (url.protocol !== "https:" &&
        !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
    )
      throw new Error();
    return url.origin;
  } catch {
    throw new McpFailure("config_invalid");
  }
}
const sessionSchema = z.strictObject({
  version: z.literal(1),
  baseUrl: z.string(),
  tenantId: z.uuid(),
  userId: z.string().min(1).max(128),
  cookie: z.string().min(1).max(4096),
  expiresAt: z.number().int().positive(),
});
export type Session = z.infer<typeof sessionSchema>;
export function validateSession(value: unknown, now = Date.now()): Session {
  const parsed = sessionSchema.safeParse(value);
  if (!parsed.success) throw new McpFailure("credential_invalid");
  const session = parsed.data;
  if (baseUrl(session.baseUrl) !== session.baseUrl) throw new McpFailure("credential_invalid");
  const prefix = session.baseUrl.startsWith("https:") ? "__Secure-kumibase.session_token=" : "kumibase.session_token=";
  if (!session.cookie.startsWith(prefix) || !/^[A-Za-z0-9._~%+=/:-]+$/.test(session.cookie.slice(prefix.length)))
    throw new McpFailure("credential_invalid");
  if (session.expiresAt <= now) throw new McpFailure("session_expired");
  return session;
}
export function sessionPath(value?: string): string {
  return value ? resolve(value) : join(homedir(), ".config", "kumibase", "mcp", "session.mcp-session.json");
}
const privateOwner = (stat: { uid: number; mode: number }, file: boolean) => {
  if (process.platform === "win32") return;
  if ((process.getuid && stat.uid !== process.getuid()) || stat.mode & (file ? 0o077 : 0o022))
    throw new McpFailure("credential_permissions");
};
export async function readSession(path: string, allowExpired = false): Promise<Session> {
  let handle;
  try {
    const directory = await lstat(dirname(path));
    if (!directory.isDirectory()) throw new McpFailure("credential_permissions");
    privateOwner(directory, false);
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 8192) throw new McpFailure("credential_invalid");
    privateOwner(stat, true);
    return validateSession(JSON.parse(await handle.readFile("utf8")), allowExpired ? 0 : Date.now());
  } catch (error) {
    if (error instanceof McpFailure) throw error;
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      throw new McpFailure("credential_missing");
    throw new McpFailure("credential_invalid");
  } finally {
    await handle?.close();
  }
}
export async function writeSession(path: string, session: Session): Promise<void> {
  validateSession(session);
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const parent = await lstat(directory);
  if (!parent.isDirectory()) throw new McpFailure("credential_permissions");
  privateOwner(parent, false);
  try {
    await readSession(path);
  } catch (error) {
    if (!(error instanceof McpFailure && ["credential_missing", "session_expired"].includes(error.code))) throw error;
  }
  const temporary = join(directory, `.mcp-session-${crypto.randomUUID()}.tmp`);
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(JSON.stringify(session) + "\n");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}
export function pinnedSession(path: string, initial: Session): () => Promise<Session> {
  return async () => {
    const current = await readSession(path);
    if (
      current.baseUrl !== initial.baseUrl ||
      current.tenantId !== initial.tenantId ||
      current.userId !== initial.userId
    )
      throw new McpFailure("identity_changed");
    return current;
  };
}
export function language(value?: string): Language {
  if (value === undefined || value === "ja") return "ja";
  if (value === "en") return "en";
  throw new McpFailure("config_invalid");
}
