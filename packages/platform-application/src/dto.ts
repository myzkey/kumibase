import type { Employee, MembershipKind, RoleKey } from "@kumibase/platform-domain";

/**
 * 画面・API に返すデータの形(DTO)。ドメインのモデルを外に漏らさない。
 */
export type EmployeeDto = {
  id: string;
  employeeCode: string;
  name: string;
  nameKana: string | null;
  hireDate: string;
  retireDate: string | null;
  version: number;
};

export type MembershipDto = {
  tenantId: string;
  tenantName: string;
  kind: MembershipKind["value"];
  roles: RoleKey[];
  employeeId: string | null;
};

export function toEmployeeDto(e: Employee): EmployeeDto {
  return {
    id: e.id.value,
    employeeCode: e.code.value,
    name: e.name.value,
    nameKana: e.nameKana?.value ?? null,
    hireDate: e.hireDate.value,
    retireDate: e.retireDate?.value ?? null,
    version: e.version.value,
  };
}
