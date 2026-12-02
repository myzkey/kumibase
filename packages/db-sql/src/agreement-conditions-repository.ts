import {
  Agreement36Id,
  AgreementConditionsRecord,
  type AgreementConditionsRepository,
} from "@kumibase/attendance-domain";
import { TenantId, UserId, Version } from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import { read, type RepositoryContext } from "./repository-context.ts";
import { json, num, str, ts } from "./row.ts";
const restore = (row: Row) =>
  AgreementConditionsRecord.reconstitute({
    tenantId: TenantId.of(str(row, "tenant_id")),
    agreementId: Agreement36Id.of(str(row, "agreement_id")),
    version: Version.of(num(row, "version")),
    conditions: json(row, "conditions"),
    reference: str(row, "reference"),
    reason: str(row, "reason"),
    recordedAt: ts(row, "recorded_at"),
    recordedBy: UserId.of(str(row, "recorded_by")),
  });
export function agreementConditionsRepository(c: RepositoryContext): AgreementConditionsRepository {
  return {
    async latest(tenant, agreement) {
      const [row] = await read(
        c,
        tenant,
        "SELECT * FROM agreement_conditions WHERE tenant_id=? AND agreement_id=? ORDER BY version DESC LIMIT 1",
        [agreement.value],
      );
      return row ? restore(row) : null;
    },
    async history(tenant, agreement) {
      return (
        await read(
          c,
          tenant,
          "SELECT * FROM agreement_conditions WHERE tenant_id=? AND agreement_id=? ORDER BY version",
          [agreement.value],
        )
      ).map(restore);
    },
    add(record) {
      // Turn a stale sequential revision into the executor's typed conflict, before a trigger can abort it.
      c.stage(
        record.tenantId,
        `INSERT INTO agreement_conditions
        (tenant_id,agreement_id,version,conditions,reference,reason,recorded_at,recorded_by)
        SELECT ?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM agreement_conditions WHERE tenant_id=? AND agreement_id=?),0)=?`,
        [
          record.tenantId.value,
          record.agreementId.value,
          record.version.value,
          JSON.stringify(record.conditions),
          record.reference,
          record.reason,
          record.recordedAt.value,
          record.recordedBy.value,
          record.tenantId.value,
          record.agreementId.value,
          record.version.value - 1,
        ],
        1,
      );
    },
  };
}
