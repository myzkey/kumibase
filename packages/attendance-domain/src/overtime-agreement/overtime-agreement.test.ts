import { evaluateAgreement36 } from "@kumibase/attendance-compliance";
import { createJpRules } from "@kumibase/jp";
import { ConflictError, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { Agreement36FindingId, Agreement36Id, WorkDuration } from "../shared/values.ts";
import { d, employeeId, H, t, tenantId, uuid, workplaceId } from "../test-helpers.ts";
import { OvertimeAgreement, OvertimeFinding, OvertimeLimits } from "./overtime-agreement.ts";

const h = (hours: number) => WorkDuration.ofHours(hours);
const general = { generalMonthly: h(45), generalAnnual: h(360), yearlyVariable: false };
const special = { monthlyWithHoliday: h(80), annual: h(600), maxMonthsOverGeneral: 6 };

const draft = () =>
  OvertimeAgreement.draft({
    id: Agreement36Id.of(uuid()),
    tenantId: tenantId(),
    workplaceId: workplaceId(),
    periodStart: d("2026-04-01"),
    limits: OvertimeLimits.of({ ...general, special }),
    now: t(1),
  });

describe("36協定", () => {
  it("休日労働だけの協定は時間外の月・年上限をともに0として保持する", () => {
    const limits = OvertimeLimits.of({ ...general, generalMonthly: h(0), generalAnnual: h(0), special: null });
    expect(limits.generalMonthly.seconds).toBe(0);
    expect(limits.generalAnnual.seconds).toBe(0);
  });
  it("協定の内容の整合: 月の上限は年の上限以下、特別条項は限度時間より大きく、回数は年12回まで", () => {
    expect(() => OvertimeLimits.of({ ...general, generalMonthly: h(0), special: null })).toThrow(ValidationError);
    expect(() => OvertimeLimits.of({ ...general, generalMonthly: h(400), special: null })).toThrow(ValidationError);
    expect(() => OvertimeLimits.of({ ...general, special: { ...special, monthlyWithHoliday: h(45) } })).toThrow(
      ValidationError,
    );
    expect(() => OvertimeLimits.of({ ...general, special: { ...special, annual: h(300) } })).toThrow(ValidationError);
    expect(() => OvertimeLimits.of({ ...general, special: { ...special, maxMonthsOverGeneral: 13 } })).toThrow(
      ValidationError,
    );
    expect(() => OvertimeLimits.of({ ...general, special: { ...special, maxMonthsOverGeneral: -1 } })).toThrow(
      ValidationError,
    );
  });

  it("届け出るまでは直せ、届け出た後は変えられない。届出日は対象期間の終わりより前", () => {
    const a = draft();
    a.revise(OvertimeLimits.of({ ...general, special: null }), t(2));
    expect(() => a.file(d("2027-04-01"), t(3))).toThrow(ValidationError);
    a.file(d("2026-03-25"), t(3));
    expect(() => a.revise(OvertimeLimits.of({ ...general, special }), t(4))).toThrow(ConflictError);
    expect(() => a.file(d("2026-03-26"), t(4))).toThrow(ConflictError);
    expect(a.pullEvents().map((e) => e.type.value)).toEqual([
      "overtime_agreement.draft",
      "overtime_agreement.revise",
      "overtime_agreement.file",
    ]);
  });

  it("対象期間は起算日から1年。判定(attendance-compliance)にそのまま渡せる", () => {
    const a = draft();
    expect(a.covers(d("2026-04-01"))).toBe(true);
    expect(a.covers(d("2027-03-31"))).toBe(true);
    expect(a.covers(d("2027-04-01"))).toBe(false);
    const findings = evaluateAgreement36({
      agreement: a.toEngine(),
      months: [
        { periodStart: "2026-04-01", periodEnd: "2026-04-30", overtimeSeconds: 101 * H, legalHolidaySeconds: 0 },
      ],
      rules: createJpRules({ sme: false, specialMeasureWorkplace: false }).overtimeLimits,
    });
    expect(findings.map((f) => f.code)).toContain("law_monthly_100h");

    const finding = OvertimeFinding.detect({
      id: Agreement36FindingId.of(uuid()),
      tenantId: a.tenantId,
      agreementId: a.id,
      employeeId: employeeId(),
      finding: findings.find((f) => f.code === "law_monthly_100h")!,
      now: t(5),
    });
    expect(finding.severity.value).toBe("violation");
    expect(finding.dedupeKey).toContain("2026-04-01:law_monthly_100h");
    finding.markNotified(t(6));
    expect(() => finding.markNotified(t(7))).toThrow(ConflictError);
  });
});

it("[AT-020] 年のみ限度延長する特別条項は月45h超0回を保存・復元できる（厚労省Q&A2-29）", () => {
  const limits = OvertimeLimits.of({ ...general, special: { ...special, maxMonthsOverGeneral: 0 } });
  const agreement = OvertimeAgreement.draft({
    id: Agreement36Id.of(uuid()),
    tenantId: tenantId(),
    workplaceId: workplaceId(),
    periodStart: d("2026-04-01"),
    limits,
    now: t(1),
  });
  expect(agreement.toEngine().special?.maxMonthsOverGeneral).toBe(0);
});
