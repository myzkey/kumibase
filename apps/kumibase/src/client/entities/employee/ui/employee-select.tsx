import type { Employee } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { Field } from "../../../shared/ui/index.ts";
export function EmployeeSelect({
  employees,
  value,
  onChange,
}: {
  employees: Employee[];
  value: string;
  onChange: (id: string) => void;
}) {
  useTranslation();
  return (
    <Field label={t("対象の従業員")}>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {employees.map((employee) => (
          <option key={employee.id} value={employee.id}>
            {employee.employeeCode}　{employee.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
