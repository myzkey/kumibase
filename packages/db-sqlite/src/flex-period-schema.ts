import { sqliteTable, text, integer, primaryKey, foreignKey } from "drizzle-orm/sqlite-core";

import { workplaces } from "./business-schema.ts";
import { employees, memberships } from "./platform-schema.ts";
export const flexPeriodConditions = sqliteTable(
  "flex_period_conditions",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    month: text("month").notNull(),
    version: integer("version").notNull(),
    conditions: text("conditions").notNull(),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: integer("reviewed_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.employeeId, t.workplaceId, t.month, t.version] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    foreignKey({ columns: [t.tenantId, t.reviewedBy], foreignColumns: [memberships.tenantId, memberships.userId] }),
  ],
);
