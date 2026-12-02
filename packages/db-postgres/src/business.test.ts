import {
  defineBusinessRepositoryContract,
  defineAttendanceApplicationContract,
  defineBusinessConstraintContract,
  type BusinessHarness,
} from "@kumibase/db-sql/testing";

import { pgExecutor, toPgPlaceholders } from "./index.ts";
import { findPgBin, startPgTestCluster } from "./test-setup.ts";

const bin = findPgBin();
const postgresHarness = async (): Promise<BusinessHarness> => {
  if (!bin) throw new Error("PostgreSQL is not installed");
  const cluster = await startPgTestCluster(bin);
  return {
    executor: pgExecutor(cluster.appPool()),
    async run(sql, params) {
      await cluster.superPool.query(toPgPlaceholders(sql), [...params]);
    },
    close: () => cluster.stop(),
  };
};

if (bin) {
  defineBusinessRepositoryContract("PostgreSQL", postgresHarness, { rls: true });
  defineBusinessConstraintContract("PostgreSQL", postgresHarness);
  defineAttendanceApplicationContract("PostgreSQL", postgresHarness);
}
