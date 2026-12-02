import { useId } from "react";

import { currentLanguage, setLanguage, t, useTranslation } from "../../../shared/i18n/index.ts";

export function LanguageSelector() {
  useTranslation();
  const id = useId();
  return (
    <div className="language-selector">
      <label htmlFor={id}>{t("表示言語")}</label>
      <select
        id={id}
        value={currentLanguage()}
        onChange={(event) => {
          const language = event.currentTarget.value;
          if (language === "ja" || language === "en") void setLanguage(language);
        }}
      >
        <option value="ja" lang="ja">
          {t("日本語")}
        </option>
        <option value="en" lang="en">
          English
        </option>
      </select>
    </div>
  );
}
