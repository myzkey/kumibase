import { defineAttendanceOperationsContract, type BusinessHarness } from "@kumibase/db-sql/testing";
import { Miniflare } from "miniflare";

import { d1Executor } from "./d1.ts";
import { openSqlite, readMigrationStatements } from "./node.ts";
defineAttendanceOperationsContract("SQLite", async (): Promise<BusinessHarness> => {
  const db = openSqlite(":memory:");
  db.migrate();
  return {
    executor: db.executor,
    async run(sql, params) {
      db.client.prepare(sql).run(...params);
    },
    async close() {
      db.close();
    },
  };
});
defineAttendanceOperationsContract("D1(miniflare)", async (): Promise<BusinessHarness> => {
  const mf = new Miniflare({
    modules: true,
    script: "export default {fetch(){return new Response('')}}",
    d1Databases: ["DB"],
  });
  const binding = await mf.getD1Database("DB");
  for (const sql of readMigrationStatements()) await binding.prepare(sql).run();
  return {
    executor: d1Executor(binding),
    async run(sql, params) {
      await binding
        .prepare(sql)
        .bind(...params)
        .run();
    },
    close: () => mf.dispose(),
  };
});
