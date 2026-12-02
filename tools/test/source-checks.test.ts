import { describe, expect, it } from "vitest";

import { auditActions, translationViolations } from "./source-checks.ts";

describe("source checks without the TypeScript compiler API", () => {
  it("collects direct, conditional and nested audit events after Unicode source text", () => {
    expect([
      ...auditActions(
        "events.ts",
        `
      const label = "日本語😀";
      P.AuditAction.of("tenant.create");
      this.event(eligible ? "leave_proposal.approve" : "leave_proposal.reject", now);
      root.revised(on, definition, now, "work_system.create");
      const unrelated = "not.an_event";
    `,
      ),
    ]).toEqual(["tenant.create", "leave_proposal.approve", "leave_proposal.reject", "work_system.create"]);
  });
  it("accepts translated labels inside functions, arrows and methods", () => {
    expect(
      translationViolations(
        "screen.tsx",
        `
      function Screen() { return <button title={t("閉じる")}>{t(\`保存する\`)}</button>; }
      const labels = () => ({ save: t("保存する") });
      const object = { caption() { return t("閉じる"); } };
    `,
      ),
    ).toEqual([]);
  });
  it.each([
    ["const label = t('保存する');", "translation frozen at module load"],
    ["function Screen() { return t('未登録の翻訳キー'); }", "missing 未登録の翻訳キー"],
    ["const label = '保存する';", "untranslated 保存する"],
    ["const label = `保存する`;", "untranslated 保存する"],
    ["function Screen() { return <button>保存する</button>; }", "untranslated 保存する"],
    ["function Screen() { return <input placeholder='保存する'/>; }", "untranslated 保存する"],
    ["import { useTranslation } from 'react-i18next';", "application adapter"],
  ])("rejects unsafe translation source: %s", (code, violation) => {
    expect(translationViolations("screen.tsx", code).some((failure) => failure.includes(violation))).toBe(true);
  });
  it("does not silently skip unparsable input", () => {
    expect(() => translationViolations("broken.tsx", "function {")).toThrow("broken.tsx");
    expect(() => auditActions("broken.ts", "const =")).toThrow("broken.ts");
  });
});
