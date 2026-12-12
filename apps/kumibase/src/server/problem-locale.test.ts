import { ConflictError } from "@kumibase/platform-domain";
import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { problemMessagesEn } from "../api/problem-messages-en.ts";
import type { Language } from "../i18n/locale.ts";
import { createConsoleDiagnosticReporter } from "./console-runtime-log.ts";
import { createHttpApp, type HttpDeps } from "./http.ts";
import { describeProblem, makeProblem, normalizeAuthError } from "./problem.ts";

const baseUrl = "https://kumibase.test";
const app = () =>
  createHttpApp({
    baseUrl,
    platform: {},
    auth: { authenticate: async () => null },
    diagnostic: createConsoleDiagnosticReporter(),
  } as unknown as HttpDeps);
describe("localized Problem Details", () => {
  it("requires an explicit language at every serializer and auth adapter call", () => {
    expectTypeOf<typeof makeProblem>().parameters.toEqualTypeOf<[string, number, string, Language]>();
    expectTypeOf<typeof describeProblem>().parameters.toEqualTypeOf<[string, string, Language]>();
    expectTypeOf<typeof normalizeAuthError>().parameters.toEqualTypeOf<[Response, string, Language]>();
  });
  it("keeps codes, type URIs and statuses invariant, with unique correlation IDs", () => {
    for (const [code, message] of Object.entries(problemMessagesEn)) {
      const ja = makeProblem(baseUrl, 409, code, "ja"),
        en = makeProblem(baseUrl, 409, code, "en");
      expect(en.code).toBe(ja.code);
      expect(en.type).toBe(ja.type);
      expect(en.status).toBe(ja.status);
      expect(en.instance).not.toBe(ja.instance);
      expect(en.detail).toBe(message);
      expect(en.title.trim()).not.toBe("");
      expect(ja.title.trim()).not.toBe("");
      expect(en.title).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
    }
  });
  it("negotiates all error paths with explicit language and cache variance", async () => {
    for (const [path, init, status] of [
      ["/api/setup", { method: "POST", body: "{bad", headers: { "content-type": "application/json" } }, 400],
      ["/api/employees", {}, 401],
      ["/api/setup", { method: "POST", body: "{}", headers: { origin: "https://other.test" } }, 403],
    ] as const) {
      const response = await app().request(baseUrl + path, {
        ...init,
        headers: { ...init.headers, "accept-language": "fr, en-US;q=0.9,ja;q=0.8" },
      });
      expect(response.status).toBe(status);
      expect(response.headers.get("content-language")).toBe("en");
      expect(response.headers.get("vary")).toContain("Accept-Language");
      const body = await response.json();
      expect(body.detail).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
      expect(body.type).toContain("/api/problems/");
    }
    const fallback = await app().request(baseUrl + "/api/employees", { headers: { "accept-language": "fr" } });
    expect(fallback.headers.get("content-language")).toBe("ja");
  });
  it("serves English JSON and HTML definitions at the same canonical type URI", async () => {
    const url = baseUrl + "/api/problems/stale_version";
    const json = await app().request(url, { headers: { "accept-language": "en" } });
    expect(json.headers.get("content-language")).toBe("en");
    expect(await json.json()).toEqual(describeProblem(baseUrl, "stale_version", "en"));
    const html = await app().request(url, { headers: { accept: "text/html", "accept-language": "en" } });
    const body = await html.text();
    expect(body).toContain('lang="en"');
    expect(body).toContain("Update conflict");
    expect(body).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
    for (const code of ["constructor", "__proto__", "unknown_too_long"]) {
      expect(describeProblem(baseUrl, code, "en").detail).toEqual(expect.any(String));
    }
  });
  it("keeps the locale headers and status for a HEAD error without a response body", async () => {
    const response = await app().request(baseUrl + "/api/employees", {
      method: "HEAD",
      headers: { "accept-language": "en" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("content-language")).toBe("en");
    expect(response.headers.get("vary")).toContain("Accept-Language");
    expect(await response.text()).toBe("");
  });
  it("normalises auth errors in English without leaking provider input or losing headers", async () => {
    const result = await normalizeAuthError(
      Response.json(
        { code: "INVALID_EMAIL_OR_PASSWORD", message: "secret SQL" },
        {
          status: 401,
          headers: { vary: "Origin", "set-cookie": "session=; Max-Age=0" },
        },
      ),
      baseUrl,
      "en",
    );
    expect(result.headers.get("vary")).toBe("Origin, Accept-Language");
    expect(result.headers.getSetCookie()).toEqual(["session=; Max-Age=0"]);
    expect(result.headers.get("content-language")).toBe("en");
    const body = await result.json();
    expect(body.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(body.detail).toBe(problemMessagesEn.INVALID_EMAIL_OR_PASSWORD);
    expect(JSON.stringify(body)).not.toMatch(/secret|SQL/);
    const unavailable = await normalizeAuthError(
      Response.json({ code: "INVALID_EMAIL_OR_PASSWORD" }, { status: 503 }),
      baseUrl,
      "en",
    );
    expect((await unavailable.json()).code).toBe("internal_error");
  });
  it("localises schema, oversized-body, conflict, not-found, auth-limit and internal errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const [path, init, status, dependencies] of [
        ["/api/setup", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }, 400, {}],
        ["/api/setup", { method: "POST", body: "x".repeat(65537) }, 413, {}],
        [
          "/api/setup",
          {},
          409,
          {
            platform: {
              setup: {
                isRequired: async () => {
                  throw new ConflictError("period_already_closed");
                },
              },
            },
          },
        ],
        ["/api/missing", {}, 404, { auth: { authenticate: async () => ({ userId: crypto.randomUUID() }) } }],
        [
          "/api/auth/sign-in/email",
          {},
          429,
          { auth: { handler: async () => Response.json({ message: "secret" }, { status: 429 }) } },
        ],
        [
          "/api/setup",
          {},
          500,
          {
            platform: {
              setup: {
                isRequired: async () => {
                  throw new Error("secret");
                },
              },
            },
          },
        ],
        ["/api/setup", {}, 500, { platform: { setup: { isRequired: async () => undefined } } }],
      ] as const) {
        const server = createHttpApp({
          baseUrl,
          platform: {},
          auth: { authenticate: async () => null },
          diagnostic: createConsoleDiagnosticReporter(),
          ...dependencies,
        } as unknown as HttpDeps);
        const response = await server.request(baseUrl + path, {
          ...init,
          headers: { ...("headers" in init ? init.headers : {}), "accept-language": "en" },
        });
        expect(response.status, path).toBe(status);
        expect(response.headers.get("content-language")).toBe("en");
        expect(
          response.headers
            .get("vary")
            ?.toLowerCase()
            .split(",")
            .map((part) => part.trim()),
        ).toContain("accept-language");
        const body = await response.json();
        expect(body).toMatchObject(describeProblem(baseUrl, body.code, "en"));
        expect(JSON.stringify(body)).not.toMatch(/[ぁ-んァ-ヶ一-龠]|secret/u);
      }
    } finally {
      log.mockRestore();
    }
  });
});
