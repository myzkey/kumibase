import { sqliteTable, text, integer, primaryKey, foreignKey } from "drizzle-orm/sqlite-core";

import { absenceRecords } from "./operation-schema.ts";
import { employees, memberships } from "./platform-schema.ts";
export const workProtections = sqliteTable(
  "work_protections",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    version: integer("version").notNull(),
    conditions: text("conditions").notNull(),
    maternityAbsenceId: text("maternity_absence_id"),
    recordedBy: text("recorded_by").notNull(),
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.employeeId, t.version] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({ columns: [t.tenantId, t.recordedBy], foreignColumns: [memberships.tenantId, memberships.userId] }),
    foreignKey({ columns: [t.maternityAbsenceId], foreignColumns: [absenceRecords.id] }),
  ],
);
