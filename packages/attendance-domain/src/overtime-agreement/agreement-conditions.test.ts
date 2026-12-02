import { ValidationError, Version } from "@kumibase/platform-domain";
import { expect, it } from "vitest";

import { Agreement36Id } from "../shared/values.ts";
import { tenantId, userId, t, uuid } from "../test-helpers.ts";
import { AgreementConditionsRecord } from "./agreement-conditions.ts";
const conditions = () => ({
  generalDailyOvertimeSeconds: 7200,
  specialDailyOvertimeSeconds: null,
  employeeIds: [uuid()],
  holidayWork: {
    maxDaysPerMonth: 2,
    maxSecondsPerDay: 14400,
    windows: [
      { start: 32400, end: 43200 },
      { start: 46800, end: 50400 },
    ],
  },
});
const input = () => ({
  tenantId: tenantId(),
  agreementId: Agreement36Id.of(uuid()),
  version: Version.initial(),
  conditions: conditions(),
  reference: "届出済36協定原本",
  reason: "初回条件を原本と照合",
  recordedAt: t(100),
  recordedBy: userId(),
});
it("36条件の原本記録は深く独立・不変で、版/資料/理由/操作者を復元する", () => {
  const raw = input(),
    record = AgreementConditionsRecord.create(raw);
  raw.conditions.employeeIds[0] = uuid();
  raw.conditions.holidayWork.windows[0]!.end = 40000;
  expect(record.conditions.employeeIds).not.toEqual(raw.conditions.employeeIds);
  expect(record.conditions.holidayWork?.windows[0]?.end).toBe(43200);
  expect(Object.isFrozen(record.conditions)).toBe(true);
  expect(Object.isFrozen(record.conditions.holidayWork?.windows[0])).toBe(true);
  const dto = record.toJSON();
  dto.conditions.employeeIds?.push(uuid());
  dto.conditions.holidayWork!.windows[0]!.end = 40000;
  expect(record.conditions.employeeIds).toHaveLength(1);
  expect(record.conditions.holidayWork?.windows[0]?.end).toBe(43200);
  expect(AgreementConditionsRecord.reconstitute({ ...raw, conditions: record.conditions }).toJSON()).toEqual(
    record.toJSON(),
  );
});
it("不完全・無効な条件と資料/理由欠落を生成時・復元時にも拒否する", () => {
  for (const make of [
    (value: Parameters<typeof AgreementConditionsRecord.create>[0]) => AgreementConditionsRecord.create(value),
    (value: Parameters<typeof AgreementConditionsRecord.reconstitute>[0]) =>
      AgreementConditionsRecord.reconstitute(value),
  ]) {
    expect(() => make({ ...input(), conditions: {} })).toThrow(ValidationError);
    expect(() => make({ ...input(), reference: " " })).toThrow(ValidationError);
    expect(() => make({ ...input(), reason: " " })).toThrow(ValidationError);
    expect(() => make({ ...input(), conditions: { ...conditions(), generalDailyOvertimeSeconds: -1 } })).toThrow(
      ValidationError,
    );
  }
});
