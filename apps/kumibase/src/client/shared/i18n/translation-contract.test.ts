import { expect, it } from "vitest";

import { t, useTranslation } from "./i18n.ts";

// This function is checked by tsc and never called; invalid translations must fail compilation.
function checkRejectedCalls(arbitraryKey: string) {
  // @ts-expect-error Unknown translation key.
  t("missing.translation.key");
  // @ts-expect-error A runtime string is not a registered key.
  t(arbitraryKey);
  // @ts-expect-error Required interpolation object omitted.
  t("対象：{{value1}}");
  // @ts-expect-error Incorrect interpolation name.
  t("対象：{{value1}}", { value2: "company" });
  // @ts-expect-error Null must be rendered explicitly by the caller.
  t("対象：{{value1}}", { value1: null });
  // @ts-expect-error Extra interpolation variables.
  t("対象：{{value1}}", { value1: "company", value2: "extra" });
  // @ts-expect-error Plain labels accept no interpolation object.
  t("会社", { value1: "extra" });
  const { t: translate } = useTranslation();
  // @ts-expect-error The hook exposes the same strict translation contract.
  translate("対象：{{value1}}");
}

it("accepts registered keys with all required interpolation values", () => {
  expect(checkRejectedCalls).toBeTypeOf("function");
  expect(t("会社")).toBe("会社");
  expect(t("対象：{{value1}}", { value1: "会社" })).toBe("対象：会社");
  expect(t("{{year}}年{{month}}月度", { year: 2026, month: 12 })).toBe("2026年12月度");
});
