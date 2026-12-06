import { singleTenantExecutor } from "@kumibase/db-sql";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { d1Executor, type D1PreparedStatementLike } from "./d1.ts";

describe("single-tenant D1 read batches", () => {
  let mf: Miniflare, binding: Awaited<ReturnType<Miniflare["getD1Database"]>>;
  let batches = 0;
  const scope = { tenantId: "tenant" };
  type Statement = ReturnType<Awaited<ReturnType<Miniflare["getD1Database"]>>["prepare"]>;
  const originals = new WeakMap<object, Statement>();
  const wrap = (statement: Statement): D1PreparedStatementLike => {
    const wrapped = {
      bind: (...values: (string | number | null)[]) => wrap(statement.bind(...values)),
      all: async () => ({ results: (await statement.all()).results }),
    };
    originals.set(wrapped, statement);
    return wrapped;
  };
  const make = () =>
    singleTenantExecutor(
      d1Executor({
        prepare: (sql) => wrap(binding.prepare(sql)),
        batch: async (statements) => {
          batches++;
          return binding.batch(
            statements.map((statement) => {
              const original = originals.get(statement);
              if (!original) throw new Error("not_a_wrapped_statement");
              return original;
            }),
          );
        },
      }),
    );
  beforeAll(async () => {
    mf = new Miniflare({
      modules: true,
      script: "export default {fetch(){return new Response('')}}",
      d1Databases: ["DB"],
    });
    binding = await mf.getD1Database("DB");
    await binding.batch([
      binding.prepare("CREATE TABLE tenants (id TEXT PRIMARY KEY)"),
      binding.prepare("CREATE TABLE touches (id TEXT PRIMARY KEY)"),
    ]);
  });
  beforeEach(async () => {
    await binding.batch([
      binding.prepare("DELETE FROM tenants"),
      binding.prepare("DELETE FROM touches"),
      binding.prepare("INSERT INTO tenants (id) VALUES ('tenant')"),
    ]);
    batches = 0;
  });
  afterAll(async () => mf?.dispose());
  it("checks the tenant and returns rows with one binding call and no writes", async () => {
    expect(await make().read(scope, "SELECT ? AS label", ["visible"])).toEqual([{ label: "visible" }]);
    expect(batches).toBe(1);
    expect((await binding.prepare("SELECT * FROM touches").all()).results).toEqual([]);
  });
  it.each(["wrong", "empty", "multiple"])("rejects %s tenant scope before a payload can change data", async (kind) => {
    if (kind === "empty") await binding.prepare("DELETE FROM tenants").run();
    if (kind === "multiple") await binding.prepare("INSERT INTO tenants (id) VALUES ('other')").run();
    await expect(
      make().read(
        kind === "wrong" ? { tenantId: "other" } : scope,
        "INSERT INTO touches (id) VALUES ('must-not-run') RETURNING id",
        [],
      ),
    ).rejects.toMatchObject({ code: "single_tenant_scope_mismatch" });
    expect((await binding.prepare("SELECT * FROM touches").all()).results).toEqual([]);
  });
  it("rechecks the database for every read instead of caching tenant eligibility", async () => {
    const db = make();
    expect(await db.read(scope, "SELECT 1 AS n", [])).toEqual([{ n: 1 }]);
    await binding.prepare("INSERT INTO tenants (id) VALUES ('other')").run();
    await expect(db.read(scope, "SELECT 1 AS n", [])).rejects.toMatchObject({ code: "single_tenant_scope_mismatch" });
  });
  it("preserves a failing payload's error when its tenant is valid", async () => {
    const error: unknown = await make()
      .read(scope, "SELECT json('invalid-payload')", [])
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).toHaveProperty("message", expect.stringMatching(/JSON/i));
    expect(error).not.toHaveProperty("code", "single_tenant_scope_mismatch");
  });
});
