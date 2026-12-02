import type { Employee, Me, Membership, RequestApi } from "../../../shared/api/index.ts";
export type Workspace = {
  me: Me;
  membership: Membership;
  employees: Employee[];
  request: RequestApi;
  reloadEmployees: () => void;
  canManage: boolean;
  canViewAll: boolean;
};
