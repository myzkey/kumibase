import { describe, expect, it } from "vitest";

import { languageFromLocale, preferredLanguage, requestLanguage } from "./locale.ts";

describe("supported locale negotiation", () => {
  it.each([
    ["en-US", "en"],
    [" JA-jp ", "ja"],
    ["fr", null],
    ["", null],
    ["english", null],
  ])("normalises %s without treating arbitrary strings as a language", (value, expected) => {
    expect(languageFromLocale(value)).toBe(expected);
  });
  it("uses the first supported browser preference, otherwise Japanese", () => {
    expect(preferredLanguage(["fr-FR", "en-GB", "ja-JP"])).toBe("en");
    expect(preferredLanguage(["ja-JP", "en-US"])).toBe("ja");
    expect(preferredLanguage(["de", "*"])).toBe("ja");
    expect(preferredLanguage([])).toBe("ja");
  });
  it.each([
    [null, "ja"],
    ["en-GB,en;q=0.8,ja;q=0.5", "en"],
    ["en;q=0.2,ja;q=0.9", "ja"],
    ["fr, en;q=0.8, ja;q=0.5", "en"],
    ["ja;q=0,en;q=0.1", "en"],
    ["en;q=0", "ja"],
    ["en;q=NaN,ja", "ja"],
    ["en;q=2,ja", "ja"],
    ["en;q=-1,ja", "ja"],
    ["en;q=0.5,ja;q=0.5", "en"],
    ["__proto__,constructor,fr", "ja"],
  ])("negotiates Accept-Language %s safely", (header, expected) => {
    expect(requestLanguage(header)).toBe(expected);
  });
});
