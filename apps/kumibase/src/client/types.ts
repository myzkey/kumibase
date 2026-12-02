import type { api } from "./api.ts";
export type {
  Employee,
  Membership,
  Me,
  Organization as OrganizationData,
  Workplace,
  WorkSystem as System,
  AttendanceContext,
  MonthlyReport,
  DailyReport,
  Punch,
  Employment,
  Assignment,
  Personnel,
  WorkplaceSettings,
  Shift,
} from "../api/generated/models.ts";
import type { Employee, Me, Membership } from "../api/generated/models.ts";
export type RequestApi = typeof api;
export type Workspace = {
  me: Me;
  membership: Membership;
  employees: Employee[];
  request: RequestApi;
  reloadEmployees: () => void;
  canManage: boolean;
  canViewAll: boolean;
};
