import { readdirSync } from "node:fs";

import { DATABASE_SCHEMA_VERSION } from "@kumibase/db-sql";
import { Miniflare } from "miniflare";
import { expect, it } from "vitest";

import { assertD1Schema } from "./d1.ts";
import { MIGRATIONS_FOLDER, readMigrationStatements } from "./node.ts";

// D1初期化で全migrationを実行するため、全体の並行実行でもDDL検証を完了できる上限を設ける。
it("D1は適用済みschema世代を確認し、新しいDBへ古いWorkerが書き込まない", async () => {
  const mf = new Miniflare({
    modules: true,
    script: "export default {fetch(){return new Response('')}}",
    d1Databases: ["DB"],
  });
  try {
    expect(
      Math.max(
        ...readdirSync(MIGRATIONS_FOLDER)
          .filter((f) => f.endsWith(".sql"))
          .map((f) => Number(f.slice(0, 4))),
      ),
    ).toBe(DATABASE_SCHEMA_VERSION);
    const db = await mf.getD1Database("DB");
    for (const sql of readMigrationStatements()) await db.prepare(sql).run();
    await expect(assertD1Schema(db)).resolves.toBeUndefined();
    await db
      .prepare("UPDATE schema_version SET version = ? WHERE id=1")
      .bind(DATABASE_SCHEMA_VERSION + 1)
      .run();
    await expect(assertD1Schema(db)).rejects.toThrow("database_schema_newer_than_application");
    await db
      .prepare("UPDATE schema_version SET version = ? WHERE id=1")
      .bind(DATABASE_SCHEMA_VERSION - 1)
      .run();
    await expect(assertD1Schema(db)).rejects.toThrow("database_migration_required");
  } finally {
    await mf.dispose();
  }
}, 30_000);
