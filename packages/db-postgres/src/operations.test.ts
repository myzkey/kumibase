import { defineAttendanceOperationsContract, type BusinessHarness } from "@kumibase/db-sql/testing";

import { pgExecutor, toPgPlaceholders } from "./index.ts";
import { findPgBin, startPgTestCluster } from "./test-setup.ts";
const bin = findPgBin();
if (bin)
  defineAttendanceOperationsContract("PostgreSQL", async (): Promise<BusinessHarness> => {
    const cluster = await startPgTestCluster(bin);
    return {
      executor: pgExecutor(cluster.appPool()),
      async run(sql, params) {
        await cluster.superPool.query(toPgPlaceholders(sql), [...params]);
      },
      close: () => cluster.stop(),
    };
  });
