export type Language = "ja" | "en";
export const languageStorageKey = "kumibase.language";

export function languageFromLocale(locale: string): Language | null {
  const language = locale.trim().toLowerCase().split("-")[0];
  return language === "ja" || language === "en" ? language : null;
}

export function preferredLanguage(locales: readonly string[]): Language {
  for (const locale of locales) {
    const language = languageFromLocale(locale);
    if (language) return language;
  }
  return "ja";
}

export function requestLanguage(header: string | null): Language {
  const preferences = (header ?? "").split(",").map((item, index) => {
    const [locale = "", ...parameters] = item.trim().split(";");
    const quality = parameters.find((parameter) => parameter.trim().startsWith("q="));
    const weight = quality === undefined ? 1 : Number(quality.trim().slice(2));
    return { locale, weight: Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : 0, index };
  });
  return preferredLanguage(
    preferences
      .filter((p) => p.weight > 0)
      .toSorted((a, b) => b.weight - a.weight || a.index - b.index)
      .map((p) => p.locale),
  );
}
