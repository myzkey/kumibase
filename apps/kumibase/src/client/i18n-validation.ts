import { useEffect } from "react";

import { i18n, t } from "./i18n.ts";

type InvalidState = Pick<
  ValidityState,
  | "valueMissing"
  | "typeMismatch"
  | "rangeUnderflow"
  | "rangeOverflow"
  | "stepMismatch"
  | "badInput"
  | "patternMismatch"
  | "tooLong"
  | "tooShort"
>;
export function validationMessage(validity: InvalidState, type: string, minimum: string, maximum: string): string {
  if (validity.valueMissing) return t("入力または選択してください。");
  if (validity.typeMismatch && type === "email") return t("有効なメールアドレスを入力してください。");
  if (validity.rangeUnderflow) return t("{{value1}}以上の値を入力してください。", { value1: minimum });
  if (validity.rangeOverflow) return t("{{value1}}以下の値を入力してください。", { value1: maximum });
  if (validity.stepMismatch) return t("指定された刻み幅の値を入力してください。");
  if (validity.tooLong || validity.tooShort) return t("入力の文字数を確認してください。");
  if (validity.badInput || validity.patternMismatch || validity.typeMismatch)
    return t("指定された形式で入力してください。");
  return t("入力内容を確認してください。");
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isControl = (target: EventTarget | null): target is Control =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

/** Native constraint validation still blocks submission; only its explanatory text is localised. */
export function useLocalizedValidation() {
  useEffect(() => {
    const invalid = (event: Event) => {
      const target = event.target;
      if (!isControl(target)) return;
      target.setCustomValidity("");
      target.setCustomValidity(
        validationMessage(
          target.validity,
          target.type,
          target.getAttribute("min") ?? "",
          target.getAttribute("max") ?? "",
        ),
      );
    };
    const clear = (event: Event) => {
      if (isControl(event.target)) event.target.setCustomValidity("");
    };
    const clearAll = () => {
      for (const target of document.querySelectorAll("input, textarea, select"))
        if (isControl(target)) target.setCustomValidity("");
    };
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("input", clear, true);
    document.addEventListener("change", clear, true);
    document.addEventListener("reset", clearAll, true);
    i18n.on("languageChanged", clearAll);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("input", clear, true);
      document.removeEventListener("change", clear, true);
      document.removeEventListener("reset", clearAll, true);
      i18n.off("languageChanged", clearAll);
    };
  }, []);
}
