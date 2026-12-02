import { describe, expect, it } from "vitest";

import { auditActions, publicProblemCodes, translationViolations } from "./source-checks.ts";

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

describe("public backend error extraction", () => {
  it("tracks namespace and aliased constructors, conditionals and HTTP error codes", () => {
    const result = publicProblemCodes(
      "service.ts",
      `
      import { ValidationError as InputError } from '@kumibase/platform-domain';
      throw new InputError('invalid_duration');
      throw new P.ConflictError(active ? 'stale_version' : 'period_closed');
      problem(c, base, 403, 'forbidden');
      makeProblem(base, 500, 'internal_error', language);
      throw new Error('private diagnostic');
    `,
    );
    expect([...result.codes]).toEqual([
      "invalid_duration",
      "stale_version",
      "period_closed",
      "forbidden",
      "internal_error",
    ]);
    expect(result.unresolved).toEqual([]);
  });
  it("records dynamic families and rejects unaudited forwarding", () => {
    const code = "throw new ValidationError(`invalid_${field}`); throw new P.ConflictError(ledger.errors[0]!.code);";
    expect([...publicProblemCodes("service.ts", code).families]).toEqual(["invalid_*"]);
    expect(publicProblemCodes("service.ts", code).unresolved).toHaveLength(1);
    expect(publicProblemCodes("service.ts", code, new Set(["ledger.errors[0]!.code"])).unresolved).toEqual([]);
    expect(publicProblemCodes("service.ts", "throw new ValidationError(unknown);").unresolved).toHaveLength(1);
  });
});
