import {
  AbsenceRecordId,
  workProtectionConditions,
  type WorkProtectionRepository,
  type WorkProtectionRecord,
} from "@kumibase/attendance-domain";
import { ConflictError, EmployeeId, UserId } from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import type { PersonnelCipher } from "./personnel-cipher.ts";
import { insert, read, type RepositoryContext } from "./repository-context.ts";
import { json, num, object, str, strOrNull, ts } from "./row.ts";
export function workProtectionRepository(
  c: RepositoryContext,
  cipher: PersonnelCipher | undefined,
): WorkProtectionRepository {
  const parse = async (tenantId: WorkProtectionRecord["tenantId"], r: Row): Promise<WorkProtectionRecord> => {
    if (!cipher) throw new ConflictError("personnel_encryption_unavailable");
    const envelope = object(json(r, "conditions")),
      version = num(r, "version"),
      employeeId = EmployeeId.of(str(r, "employee_id"));
    const decrypted = await cipher.decrypt(
      str(envelope, "encryptedConditions"),
      `${tenantId.value}:${employeeId.value}:work-protection:${version}`,
    );
    return {
      tenantId,
      employeeId: EmployeeId.of(str(r, "employee_id")),
      version: num(r, "version"),
      conditions: workProtectionConditions(JSON.parse(decrypted)),
      maternityAbsenceId:
        strOrNull(r, "maternity_absence_id") === null ? null : AbsenceRecordId.of(str(r, "maternity_absence_id")),
      recordedBy: UserId.of(str(r, "recorded_by")),
      recordedAt: ts(r, "recorded_at"),
    };
  };
  return {
    async latest(t, e) {
      const [r] = await read(
        c,
        t,
        "SELECT * FROM work_protections WHERE tenant_id = ? AND employee_id = ? ORDER BY version DESC LIMIT 1",
        [e.value],
      );
      return r ? parse(t, r) : null;
    },
    async history(t, e) {
      return Promise.all(
        (
          await read(c, t, "SELECT * FROM work_protections WHERE tenant_id = ? AND employee_id = ? ORDER BY version", [
            e.value,
          ])
        ).map((r) => parse(t, r)),
      );
    },
    add(r) {
      if (!cipher) throw new ConflictError("personnel_encryption_unavailable");
      const plaintext = JSON.stringify(r.conditions),
        tenantId = r.tenantId,
        aad = `${r.tenantId.value}:${r.employeeId.value}:work-protection:${r.version}`;
      const values = {
        tenant_id: r.tenantId.value,
        employee_id: r.employeeId.value,
        version: r.version,
        maternity_absence_id: r.maternityAbsenceId?.value ?? null,
        recorded_by: r.recordedBy.value,
        recorded_at: r.recordedAt.value,
      };
      c.defer(tenantId, async () => {
        const encrypted = await cipher.encrypt(plaintext, aad);
        const ops: Parameters<RepositoryContext["stage"]>[] = [];
        insert(
          {
            ...c,
            stage: (...args) => {
              ops.push(args);
            },
          },
          tenantId,
          "work_protections",
          { ...values, conditions: JSON.stringify({ encryptedConditions: encrypted }) },
        );
        return ops.map(([, sql, params]) => ({ sql, params }));
      });
    },
  };
}
