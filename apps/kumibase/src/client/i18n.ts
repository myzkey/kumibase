import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import { languageFromLocale, languageStorageKey, preferredLanguage, type Language } from "../i18n/locale.ts";
import { messagesEn } from "../i18n/messages-en.ts";
import { messagesJa } from "../i18n/messages-ja.ts";

export { useTranslation } from "react-i18next";
export type { Language } from "../i18n/locale.ts";

export function initialLanguage(storage?: Pick<Storage, "getItem">, locales: readonly string[] = []): Language {
  try {
    const saved = storage?.getItem(languageStorageKey);
    if (saved === "ja" || saved === "en") return saved;
  } catch {
    // Browser storage may be unavailable; language selection must not block sign-in.
  }
  return preferredLanguage(locales);
}

function browserLanguage(): Language {
  if (typeof window === "undefined") return "ja";
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    /* Use browser preferences. */
  }
  return initialLanguage(storage, navigator.languages);
}

export const i18n = createInstance();
void i18n.use(initReactI18next).init({
  resources: { ja: { translation: messagesJa }, en: { translation: messagesEn } },
  lng: browserLanguage(),
  supportedLngs: ["ja", "en"],
  fallbackLng: "ja",
  initAsync: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false }, // React escapes text and attributes; translations never render HTML.
  react: { useSuspense: false },
});

export const currentLanguage = (): Language => languageFromLocale(i18n.resolvedLanguage ?? i18n.language) ?? "ja";
export const intlLocale = () => (currentLanguage() === "ja" ? "ja-JP" : "en-US");
export const t = (key: string, values: Record<string, unknown> = {}): string => i18n.t(key, values);

function updateDocument() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = currentLanguage();
  document.title = currentLanguage() === "ja" ? "kumibase — 勤怠と労務" : "kumibase — Attendance & HR";
}
i18n.on("languageChanged", updateDocument);
updateDocument();

export async function setLanguage(language: Language): Promise<void> {
  if (language !== "ja" && language !== "en") return;
  await i18n.changeLanguage(language);
  try {
    localStorage.setItem(languageStorageKey, language);
  } catch {
    /* Selection still works for this session. */
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== languageStorageKey && event.key !== null) return;
    const language =
      event.newValue === "ja" || event.newValue === "en" ? event.newValue : preferredLanguage(navigator.languages);
    void i18n.changeLanguage(language);
  });
}
