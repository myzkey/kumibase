import type { UnitOfWork } from "@kumibase/platform-application";
import {
  CalendarDate,
  Department,
  DepartmentId,
  DepartmentName,
  EffectiveHistory,
  EmployeeId,
  EmploymentHistory,
  EmploymentType,
  Gender,
  JobTitle,
  PersonnelRecord,
  PostalAddress,
  RetireReason,
  StatutoryPersonnelDetails,
  TenantId,
  TimeZone,
  Version,
  Workplace,
  WorkplaceId,
  WorkplaceName,
} from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import type { PersonnelCipher } from "./personnel-cipher.ts";
import {
  additions,
  historyRows,
  insert,
  read,
  remember,
  type RepositoryContext,
  type Values,
  updateVersion,
} from "./repository-context.ts";
import { bool, num, str, strOrNull, ts, tsOrNull } from "./row.ts";

type PlatformRepositories = Pick<UnitOfWork, "workplaces" | "departments" | "employmentHistories" | "personnelRecords">;
const dateOrNull = (r: Row, k: string) => {
  const v = strOrNull(r, k);
  return v === null ? null : CalendarDate.of(v);
};
const workplace = (r: Row) =>
  Workplace.reconstitute({
    id: WorkplaceId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    name: WorkplaceName.of(str(r, "name")),
    specialMeasure: bool(r, "special_measure"),
    timeZone: TimeZone.of(str(r, "timezone")),
    version: Version.of(num(r, "version")),
    createdAt: ts(r, "created_at"),
    updatedAt: ts(r, "updated_at"),
  });
const department = (r: Row) => {
  const parent = strOrNull(r, "parent_id");
  return Department.reconstitute({
    id: DepartmentId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    name: DepartmentName.of(str(r, "name")),
    parentId: parent === null ? null : DepartmentId.of(parent),
    closedAt: tsOrNull(r, "closed_at"),
    version: Version.of(num(r, "version")),
    createdAt: ts(r, "created_at"),
    updatedAt: ts(r, "updated_at"),
  });
};
const employmentRows = (h: EmploymentHistory): Values[] =>
  h.history.entries.map((e) => ({
    tenant_id: h.tenantId.value,
    employee_id: h.employeeId.value,
    effective_from: e.effectiveFrom.value,
    workplace_id: e.value.workplaceId.value,
    department_id: e.value.departmentId?.value ?? null,
    job_title: e.value.jobTitle?.value ?? null,
    employment_type: e.value.employmentType.value,
  }));

export function platformRepositories(c: RepositoryContext, cipher: PersonnelCipher | undefined): PlatformRepositories {
  const requireCipher = () => {
    if (!cipher) throw new Error("personnel encryption key is not configured");
    return cipher;
  };
  const personnelValues = (p: PersonnelRecord) => {
    // 値は add/update の呼出時点で捕捉し、暗号化は commit の前に完了する。
    const values: Values = {
      tenant_id: p.tenantId.value,
      employee_id: p.employeeId.value,
      birth_date: p.birthDate?.value ?? null,
      gender: p.gender?.value ?? null,
      address: p.address?.value ?? null,
      retire_reason: p.retireReason?.value ?? null,
      statutory_details: p.statutoryDetails ? JSON.stringify(p.statutoryDetails) : null,
      anonymized_at: p.anonymizedAt?.value ?? null,
      version: p.version.value,
      updated_at: p.updatedAt.value,
    };
    const encryption = requireCipher();
    return async () => {
      for (const column of ["birth_date", "address", "statutory_details"] as const) {
        const v = values[column];
        if (typeof v === "string")
          values[column] = await encryption.encrypt(v, `${p.tenantId.value}:${p.employeeId.value}:${column}`);
      }
      return values;
    };
  };
  return {
    workplaces: {
      async findById(t, id) {
        const [r] = await read(c, t, "SELECT * FROM workplaces WHERE tenant_id = ? AND id = ?", [id.value]);
        return r ? workplace(r) : null;
      },
      async listByTenant(t) {
        return (await read(c, t, "SELECT * FROM workplaces WHERE tenant_id = ? ORDER BY name, id", [])).map(workplace);
      },
      add(w) {
        insert(c, w.tenantId, "workplaces", {
          id: w.id.value,
          tenant_id: w.tenantId.value,
          name: w.name.value,
          special_measure: Number(w.specialMeasure),
          timezone: w.timeZone.value,
          version: w.version.value,
          created_at: w.createdAt.value,
          updated_at: w.updatedAt.value,
        });
      },
      update(w) {
        updateVersion(c, w.tenantId, "workplaces", { id: w.id.value }, w.version, {
          name: w.name.value,
          special_measure: Number(w.specialMeasure),
          timezone: w.timeZone.value,
          updated_at: w.updatedAt.value,
        });
      },
    },
    departments: {
      async findById(t, id) {
        const [r] = await read(c, t, "SELECT * FROM departments WHERE tenant_id = ? AND id = ?", [id.value]);
        return r ? department(r) : null;
      },
      async listByTenant(t) {
        return (await read(c, t, "SELECT * FROM departments WHERE tenant_id = ? ORDER BY name, id", [])).map(
          department,
        );
      },
      add(d) {
        insert(c, d.tenantId, "departments", {
          id: d.id.value,
          tenant_id: d.tenantId.value,
          parent_id: d.parentId?.value ?? null,
          name: d.name.value,
          closed_at: d.closedAt?.value ?? null,
          version: d.version.value,
          created_at: d.createdAt.value,
          updated_at: d.updatedAt.value,
        });
      },
      update(d) {
        updateVersion(c, d.tenantId, "departments", { id: d.id.value }, d.version, {
          parent_id: d.parentId?.value ?? null,
          name: d.name.value,
          closed_at: d.closedAt?.value ?? null,
          updated_at: d.updatedAt.value,
        });
      },
    },
    employmentHistories: {
      async findByEmployee(t, id) {
        const rows = await historyRows(c, t, "employment_histories", "employment_terms", "employee_id", id.value);
        const r = rows[0];
        if (!r) return null;
        const h = EmploymentHistory.reconstitute({
          employeeId: id,
          tenantId: t,
          version: Version.of(num(r, "version")),
          updatedAt: ts(r, "updated_at"),
          history: EffectiveHistory.of(
            rows.map((v) => {
              const dep = strOrNull(v, "department_id"),
                title = strOrNull(v, "job_title");
              return {
                effectiveFrom: CalendarDate.of(str(v, "effective_from")),
                value: {
                  workplaceId: WorkplaceId.of(str(v, "workplace_id")),
                  departmentId: dep === null ? null : DepartmentId.of(dep),
                  jobTitle: title === null ? null : JobTitle.of(title),
                  employmentType: EmploymentType.of(str(v, "employment_type")),
                },
              };
            }),
          ),
        });
        return remember(h, employmentRows(h));
      },
      add(h) {
        insert(c, h.tenantId, "employment_histories", {
          tenant_id: h.tenantId.value,
          employee_id: h.employeeId.value,
          version: h.version.value,
          updated_at: h.updatedAt.value,
        });
        for (const r of employmentRows(h)) insert(c, h.tenantId, "employment_terms", r);
      },
      update(h) {
        const rows = additions(h, employmentRows(h));
        updateVersion(c, h.tenantId, "employment_histories", { employee_id: h.employeeId.value }, h.version, {
          updated_at: h.updatedAt.value,
        });
        for (const r of rows) insert(c, h.tenantId, "employment_terms", r);
      },
    },
    personnelRecords: {
      async findByEmployee(t, id) {
        const [r] = await read(c, t, "SELECT * FROM employee_personnel WHERE tenant_id = ? AND employee_id = ?", [
          id.value,
        ]);
        if (!r) return null;
        const encryption = requireCipher();
        const decoded = { ...r };
        for (const column of ["birth_date", "address", "statutory_details"] as const) {
          const v = strOrNull(r, column);
          decoded[column] = v === null ? null : await encryption.decrypt(v, `${t.value}:${id.value}:${column}`);
        }
        const gender = strOrNull(r, "gender"),
          address = strOrNull(decoded, "address"),
          reason = strOrNull(r, "retire_reason");
        return PersonnelRecord.reconstitute({
          employeeId: EmployeeId.of(str(r, "employee_id")),
          tenantId: t,
          birthDate: dateOrNull(decoded, "birth_date"),
          gender: gender === null ? null : Gender.of(gender),
          address: address === null ? null : PostalAddress.of(address),
          retireReason: reason === null ? null : RetireReason.of(reason),
          statutoryDetails:
            strOrNull(decoded, "statutory_details") === null
              ? null
              : StatutoryPersonnelDetails.parse(str(decoded, "statutory_details")),
          anonymizedAt: tsOrNull(r, "anonymized_at"),
          version: Version.of(num(r, "version")),
          updatedAt: ts(r, "updated_at"),
        });
      },
      add(p) {
        const prepare = personnelValues(p);
        c.defer(p.tenantId, async () => {
          const ops: Parameters<RepositoryContext["stage"]>[] = [];
          insert(
            {
              ...c,
              stage: (...args) => {
                ops.push(args);
              },
            },
            p.tenantId,
            "employee_personnel",
            await prepare(),
          );
          return ops.map(([, sql, params]) => ({ sql, params }));
        });
      },
      update(p) {
        const prepare = personnelValues(p),
          tenant = p.tenantId,
          employee = p.employeeId.value,
          version = p.version;
        c.defer(tenant, async () => {
          const v = await prepare();
          delete v.tenant_id;
          delete v.employee_id;
          const ops: Parameters<RepositoryContext["stage"]>[] = [];
          updateVersion(
            {
              ...c,
              stage: (...args) => {
                ops.push(args);
              },
            },
            tenant,
            "employee_personnel",
            { employee_id: employee },
            version,
            v,
          );
          return ops.map(([, sql, params]) => ({ sql, params, expectChanges: 1 }));
        });
      },
    },
  };
}
