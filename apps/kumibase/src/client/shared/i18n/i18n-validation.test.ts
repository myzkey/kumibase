import { afterEach, expect, it } from "vitest";

import { validationMessage } from "./i18n-validation.ts";
import { setLanguage } from "./i18n.ts";

const valid = {
  valueMissing: false,
  typeMismatch: false,
  rangeUnderflow: false,
  rangeOverflow: false,
  stepMismatch: false,
  badInput: false,
  patternMismatch: false,
  tooLong: false,
  tooShort: false,
};
afterEach(async () => {
  await setLanguage("ja");
});
it("translates required and email errors independently of browser locale", async () => {
  expect(validationMessage({ ...valid, valueMissing: true }, "text", "", "")).toBe("入力または選択してください。");
  await setLanguage("en");
  expect(validationMessage({ ...valid, valueMissing: true }, "text", "", "")).toBe(
    "Enter a value or make a selection.",
  );
  expect(validationMessage({ ...valid, typeMismatch: true }, "email", "", "")).toBe("Enter a valid email address.");
});
it("preserves configured numerical limits in translated validation", async () => {
  await setLanguage("en");
  expect(validationMessage({ ...valid, rangeUnderflow: true }, "number", "1.5", "10")).toBe(
    "Enter a value of at least 1.5.",
  );
  expect(validationMessage({ ...valid, rangeOverflow: true }, "number", "1.5", "10")).toBe(
    "Enter a value no greater than 10.",
  );
});
it("localises format, character and increment failures without displaying input", async () => {
  await setLanguage("en");
  for (const flag of ["stepMismatch", "patternMismatch", "badInput", "tooLong", "tooShort"] as const) {
    const message = validationMessage({ ...valid, [flag]: true }, "text", "", "");
    expect(message).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
    expect(message).not.toContain("{{");
  }
});
