import {
  defineBusinessRepositoryContract,
  defineAttendanceApplicationContract,
  defineBusinessConstraintContract,
  type BusinessHarness,
} from "@kumibase/db-sql/testing";
import { Miniflare } from "miniflare";

import { d1Executor } from "./d1.ts";
import { openSqlite, readMigrationStatements } from "./node.ts";

const sqliteHarness = async (): Promise<BusinessHarness> => {
  const sqlite = openSqlite(":memory:");
  sqlite.migrate();
  return {
    executor: sqlite.executor,
    async run(sql, params) {
      sqlite.client.prepare(sql).run(...params);
    },
    async close() {
      sqlite.close();
    },
  };
};

const d1Harness = async (): Promise<BusinessHarness> => {
  const mf = new Miniflare({
    modules: true,
    script: "export default {fetch(){return new Response('')}}",
    d1Databases: ["DB"],
  });
  const binding = await mf.getD1Database("DB");
  for (const sql of readMigrationStatements()) await binding.prepare(sql).run();
  // miniflare のジェネリックな results を、アダプタの最小インターフェースに合わせる。
  const executor = d1Executor(binding);
  return {
    executor,
    async run(sql, params) {
      await binding
        .prepare(sql)
        .bind(...params)
        .run();
    },
    close: () => mf.dispose(),
  };
};

for (const [name, make] of [
  ["SQLite", sqliteHarness],
  ["D1(miniflare)", d1Harness],
] as const) {
  defineBusinessRepositoryContract(name, make);
  defineBusinessConstraintContract(name, make);
  // D1 exercises many real workerd/SQLite round trips per case alongside other
  // integration suites; its deadline is a hang guard, not a performance budget.
  defineAttendanceApplicationContract(name, make, name === "D1(miniflare)" ? 15000 : 5000);
}
