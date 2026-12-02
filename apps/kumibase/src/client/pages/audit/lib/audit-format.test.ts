import { afterEach, expect, it } from "vitest";

import { setLanguage } from "../../../shared/i18n/index.ts";
import { auditAction, auditField, auditSubject, auditValue } from "./audit-format.ts";

afterEach(() => setLanguage("ja"));

it("localises the setup audit records and re-evaluates labels after switching language", async () => {
  expect(auditAction("tenant.create")).toBe("会社を登録");
  expect(auditSubject("tenant:company-id")).toBe("会社: company-id");
  expect(auditField("size")).toBe("企業規模");
  expect(auditValue("tenant.create", "size", "sme")).toBe("中小企業");
  expect(auditAction("invitation.issue")).toBe("招待を発行");
  expect(auditValue("invitation.issue", "kind", "bootstrap_admin")).toBe("初回管理者");
  expect(auditValue("invitation.issue", "roles", ["admin", "hr"])).toBe("管理者、労務担当");
  await setLanguage("en");
  expect(auditAction("tenant.create")).toBe("Company registered");
  expect(auditSubject("tenant:company-id")).toBe("Company: company-id");
  expect(auditField("size")).toBe("Enterprise size");
  expect(auditValue("tenant.create", "size", "sme")).toBe("Small or medium enterprise");
  expect(auditAction("invitation.issue")).toBe("Invitation issued");
  expect(auditValue("invitation.issue", "kind", "bootstrap_admin")).toBe("Initial administrator");
  expect(auditValue("invitation.issue", "roles", ["admin", "hr"])).toBe("Administrator, HR staff");
});

it("uses the event context for ambiguous codes and preserves entered text and IDs", () => {
  expect(auditValue("punch.record", "kind", "clock_in")).toBe("出勤");
  expect(auditValue("punch.record", "source", "web")).toBe("ブラウザー");
  expect(auditValue("leave.grant", "source", "manual")).toBe("手動付与");
  expect(auditValue("employee.register", "code", "admin")).toBe("admin");
  expect(auditValue("overtime_agreement.detect", "code", "law_monthly_100h")).toBe("休日労働を含む単月100時間以上");
  for (const value of ["admin", "tenant.create", "株式会社 山田", "<script>unsafe()</script>", "{{value1}}"])
    expect(auditValue("leave.review", "reason", value)).toBe(value);
  expect(auditValue("absence.record", "kind", "会社独自の休暇")).toBe("会社独自の休暇");
  expect(auditValue("invitation.accept", "userId", "user-id")).toBe("user-id");
  expect(auditSubject("unknown:original:id")).toBe("unknown: original:id");
  expect(auditSubject("legacy-subject")).toBe("legacy-subject");
  expect(auditAction("future.action")).toBe("future.action");
  expect(auditField("futureField")).toBe("futureField");
  expect(auditValue("tenant.create", "size", "future_size")).toBe("future_size");
  expect(auditAction("__proto__")).toBe("__proto__");
});

it("renders changed field names, weekdays, flags, nulls and structured values without losing values", async () => {
  expect(auditValue("employee.rename", "fields", ["name", "name_kana"])).toBe("名称、氏名のフリガナ");
  expect(auditValue("holiday_calendar.revise", "holidayWeekdays", ["0", "6"])).toBe("日、土");
  expect(auditValue("work_rule.revise", "autoDeductBreak", false)).toBe("いいえ");
  expect(auditValue("request.decide", "decision", "approve")).toBe("承認");
  expect(auditValue("leave.take", "hours", null)).toBe("—");
  expect(auditValue("leave.take", "hours", 0)).toBe("0");
  expect(auditValue("future.action", "futureField", { original: [0, false] })).toBe('{"original":[0,false]}');
  await setLanguage("en");
  expect(auditValue("holiday_calendar.revise", "holidayWeekdays", ["0", "6"])).toBe("Sun, Sat");
  expect(auditValue("work_rule.revise", "autoDeductBreak", true)).toBe("Yes");
});
