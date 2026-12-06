import { unlink } from "node:fs/promises";

import * as schema from "@kumibase/api-contract/schemas";

import { readJson, send, type Fetch } from "./api-client.ts";
import { McpFailure, type Language } from "./messages.ts";
import { baseUrl, readSession, type Session } from "./session.ts";

export type Login = { baseUrl: string; email: string; password: string; tenantId?: string | undefined };
export async function login(
  input: Login,
  language: Language,
  selectTenant: (memberships: typeof schema.me._output.memberships) => Promise<string>,
  readCode: () => Promise<string>,
  fetcher: Fetch = globalThis.fetch,
): Promise<Session> {
  const origin = baseUrl(input.baseUrl);
  const cookies = new Map<string, string>();
  let expiration = Date.now() + 7 * 86400_000;
  const call = async (path: string, data?: unknown) => {
    const response = await send(fetcher, origin + path, {
      method: data === undefined ? "GET" : "POST",
      headers: {
        origin,
        cookie: [...cookies.values()].join("; "),
        "accept-language": language,
        accept: "application/json",
        "content-type": "application/json",
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new McpFailure("auth_failed");
    }
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0] ?? "",
        split = pair.indexOf("=");
      if (split < 1) continue;
      const name = pair.slice(0, split);
      if (!/^(__Secure-)?kumibase\.(session_token|two_factor)$/.test(name)) continue;
      cookies.set(name, pair);
      if (name.endsWith("session_token")) {
        const maxAge = header.match(/;\s*Max-Age=(\d+)/i);
        if (maxAge) expiration = Math.min(expiration, Date.now() + Number(maxAge[1]) * 1000);
      }
    }
    return readJson(response);
  };
  const signedIn = await call("/api/auth/sign-in/email", { email: input.email, password: input.password });
  const name = origin.startsWith("https:") ? "__Secure-kumibase.session_token" : "kumibase.session_token";
  if (!cookies.has(name)) {
    if (
      !signedIn ||
      typeof signedIn !== "object" ||
      !("twoFactorRedirect" in signedIn) ||
      signedIn.twoFactorRedirect !== true
    )
      throw new McpFailure("auth_challenge");
    const code = await readCode();
    if (!/^\d{6}$/.test(code)) throw new McpFailure("auth_failed");
    await call("/api/auth/two-factor/verify-totp", { code, trustDevice: false });
  }
  const cookie = cookies.get(name);
  if (!cookie) throw new McpFailure("auth_failed");
  try {
    const parsed = schema.me.safeParse(await call("/api/me"));
    if (!parsed.success) throw new McpFailure("invalid_response");
    const memberships = parsed.data.memberships;
    const tenantId =
      input.tenantId ?? (memberships.length === 1 ? memberships[0]!.tenantId : await selectTenant(memberships));
    if (!memberships.some((membership) => membership.tenantId === tenantId)) throw new McpFailure("tenant_required");
    return { version: 1, baseUrl: origin, tenantId, userId: parsed.data.user.userId, cookie, expiresAt: expiration };
  } catch (error) {
    await revoke({ baseUrl: origin, cookie }, language, fetcher).catch(() => undefined);
    throw error;
  }
}
export async function revoke(
  session: Pick<Session, "baseUrl" | "cookie">,
  language: Language,
  fetcher: Fetch = globalThis.fetch,
): Promise<void> {
  const response = await send(fetcher, session.baseUrl + "/api/auth/sign-out", {
    method: "POST",
    headers: {
      origin: session.baseUrl,
      cookie: session.cookie,
      "accept-language": language,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (!response.ok && response.status !== 401) throw new McpFailure("logout_failed");
  await response.body?.cancel();
}
export async function logout(path: string, language: Language, fetcher: Fetch = globalThis.fetch): Promise<void> {
  let session: Session;
  try {
    session = await readSession(path, true);
  } catch (error) {
    if (error instanceof McpFailure && error.code === "credential_missing") {
      await unlink(path).catch(() => undefined);
      return;
    }
    throw error;
  }
  let failed = false;
  try {
    await revoke(session, language, fetcher);
  } catch {
    failed = true;
  }
  await unlink(path);
  if (failed) throw new McpFailure("logout_failed");
}
