import { calculate, type WorkSystem as EngineSystem } from "@kumibase/attendance-engine";
import { startOfLocalDay } from "@kumibase/datetime";
import { createJpRules } from "@kumibase/jp";
import {
  Employee,
  EmployeeCode,
  EmployeeId,
  PersonName,
  TimeZone,
  Workplace,
  WorkplaceName,
} from "@kumibase/platform-domain";

import { ClosingDay, EngineVersion, PayrollMonth } from "../shared/values.ts";
import { d, t, tenantId, uuid, workplaceId } from "../test-helpers.ts";
import { AttendanceBook } from "./attendance-book.ts";
export function fixture(system: EngineSystem = { kind: "fixed" }, missingOut = false) {
  const tenant = tenantId();
  const employee = Employee.register({
    id: EmployeeId.of(uuid()),
    tenantId: tenant,
    code: EmployeeCode.of("001"),
    name: PersonName.of("山田"),
    nameKana: null,
    hireDate: d("2026-04-01"),
    now: t(1),
  });
  const workplace = Workplace.create({
    id: workplaceId(),
    tenantId: tenant,
    name: WorkplaceName.of("本社"),
    specialMeasure: false,
    timeZone: TimeZone.tokyo(),
    now: t(1),
  });
  const month = PayrollMonth.of("2026-04"),
    closingDay = ClosingDay.endOfMonth();
  const at = startOfLocalDay("2026-04-01", 9 * 3600) + 9 * 3600;
  const calculation = calculate({
    period: { start: "2026-04-01", end: "2026-04-30" },
    rules: createJpRules({ sme: false, specialMeasureWorkplace: false }).workingTime,
    timeZoneOffset: 9 * 3600,
    weekStart: 0,
    workSystem: system,
    punches: missingOut
      ? [{ kind: "clock_in", at }]
      : [
          { kind: "clock_in", at },
          { kind: "clock_out", at: at + 61 },
        ],
    dayContext: () => ({
      legalHoliday: false,
      scheduledHoliday: false,
      schedule: { start: 9 * 3600, end: 18 * 3600, breakSeconds: 3600 },
    }),
  });
  const input = { employee, workplace, month, closingDay, calculation, engineVersion: EngineVersion.of("test.1") };
  return { ...input, book: AttendanceBook.capture(input) };
}
