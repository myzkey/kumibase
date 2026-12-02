import { Employee } from "./employee/employee.ts";
import { CalendarDate, EmployeeCode, EmployeeId, PersonName, TenantId, Timestamp } from "./shared/values.ts";
export const date = (value: string) => CalendarDate.of(value);
export const time = (value: number) => Timestamp.of(value);
export const newTenant = () => TenantId.of(crypto.randomUUID());
export const newEmployee = (tenantId = newTenant()) =>
  Employee.register({
    id: EmployeeId.of(crypto.randomUUID()),
    tenantId,
    code: EmployeeCode.of("E-001"),
    name: PersonName.of("山田太郎"),
    nameKana: null,
    hireDate: date("2026-04-01"),
    now: time(1),
  });
