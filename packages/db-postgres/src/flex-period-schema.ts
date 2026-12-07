import { pgTable, text, bigint, primaryKey, foreignKey } from "drizzle-orm/pg-core";

import { workplaces } from "./business-schema.ts";
import { employees, memberships } from "./platform-schema.ts";
export const flexPeriodConditions = pgTable(
  "flex_period_conditions",
  {
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    workplaceId: text("workplace_id").notNull(),
    month: text("month").notNull(),
    version: bigint("version", { mode: "number" }).notNull(),
    conditions: text("conditions").notNull(),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: bigint("reviewed_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.employeeId, t.workplaceId, t.month, t.version] }),
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    foreignKey({ columns: [t.tenantId, t.workplaceId], foreignColumns: [workplaces.tenantId, workplaces.id] }),
    foreignKey({ columns: [t.tenantId, t.reviewedBy], foreignColumns: [memberships.tenantId, memberships.userId] }),
  ],
);
