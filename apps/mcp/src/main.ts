import { createInterface } from "node:readline/promises";
import type { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { login, logout, revoke } from "./login.ts";
import { McpFailure, errorMessage, messages } from "./messages.ts";
import { createMcpServer } from "./server.ts";
import { language, pinnedSession, readSession, sessionPath, writeSession } from "./session.ts";

const locale = process.env.KUMIBASE_MCP_LANGUAGE === "en" ? "en" : "ja";
async function prompt(question: string, secret = false): Promise<string> {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new McpFailure("interactive_required");
  let muted = false;
  const output: Writable = new (await import("node:stream")).Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stderr.write(chunk);
      done();
    },
  });
  const reader = createInterface({ input: process.stdin, output, terminal: true });
  const asking = reader.question(question);
  muted = secret;
  try {
    return await asking;
  } finally {
    muted = false;
    if (secret) process.stderr.write("\n");
    reader.close();
  }
}
async function main() {
  const lang = language(process.env.KUMIBASE_MCP_LANGUAGE);
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      strict: true,
      options: {
        "session-file": { type: "string" },
        "base-url": { type: "string" },
        "tenant-id": { type: "string" },
        help: { type: "boolean" },
      },
    });
  } catch {
    throw new McpFailure("invalid_arguments");
  }
  const command = parsed.positionals[0] ?? "serve";
  if (parsed.positionals.length > 1) throw new McpFailure("invalid_arguments");
  if (parsed.values.help) {
    process.stderr.write(
      "kumibase-mcp [serve|login|logout] [--session-file PATH]\nlogin --base-url https://your-kumibase.example [--tenant-id UUID]\nKUMIBASE_MCP_LANGUAGE=ja|en\n",
    );
    return;
  }
  if (
    !["serve", "login", "logout"].includes(command) ||
    (command !== "login" && (parsed.values["base-url"] || parsed.values["tenant-id"]))
  )
    throw new McpFailure("invalid_arguments");
  const path = sessionPath(parsed.values["session-file"] ?? process.env.KUMIBASE_MCP_SESSION_FILE);
  if (command === "login") {
    const url = parsed.values["base-url"] ?? process.env.KUMIBASE_BASE_URL;
    if (!url) throw new McpFailure("config_invalid");
    const email = await prompt(messages[lang].email_prompt),
      password = await prompt(messages[lang].password_prompt, true);
    const session = await login(
      { baseUrl: url, email, password, tenantId: parsed.values["tenant-id"] },
      lang,
      async (memberships) => {
        if (!memberships.length) throw new McpFailure("tenant_required");
        memberships.forEach((membership, index) => process.stderr.write(`${index + 1}. ${membership.tenantName}\n`));
        const index = Number(await prompt(messages[lang].tenant_prompt)) - 1;
        if (!Number.isInteger(index) || !memberships[index]) throw new McpFailure("tenant_required");
        return memberships[index].tenantId;
      },
      () => prompt(messages[lang].totp_prompt, true),
    );
    try {
      await writeSession(path, session);
    } catch (error) {
      await revoke(session, lang).catch(() => undefined);
      throw error;
    }
    process.stderr.write(messages[lang].login_done + "\n");
    return;
  }
  if (command === "logout") {
    await logout(path, lang);
    process.stderr.write(messages[lang].logout_done + "\n");
    return;
  }
  const initial = await readSession(path);
  const handle = serveStdio(() => createMcpServer(pinnedSession(path, initial), lang), {
    onerror: () => process.stderr.write(messages[lang].internal_error + "\n"),
  });
  const stop = () => {
    void handle.close().catch(() => undefined);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
await main().catch((error: unknown) => {
  process.stderr.write(errorMessage(error, locale).message + "\n");
  process.exitCode = 1;
});
