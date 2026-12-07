import { pgTable, text, bigint, primaryKey, foreignKey } from "drizzle-orm/pg-core";

import { absenceRecords } from "./operation-schema.ts";
import { employees, memberships } from "./platform-schema.ts";
export const workProtections = pgTable(
  "work_protections",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    version: bigint("version", { mode: "number" }).notNull(),
    conditions: text("conditions").notNull(),
    maternityAbsenceId: text("maternity_absence_id"),
    recordedBy: text("recorded_by").notNull(),
    recordedAt: bigint("recorded_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.employeeId, t.version] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({ columns: [t.tenantId, t.recordedBy], foreignColumns: [memberships.tenantId, memberships.userId] }),
    foreignKey({ columns: [t.maternityAbsenceId], foreignColumns: [absenceRecords.id] }),
  ],
);
