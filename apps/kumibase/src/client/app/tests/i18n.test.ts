import { afterEach, describe, expect, it, vi } from "vitest";

import { problemMessagesEn } from "../../../api/problem-messages-en.ts";
import { problemMessages } from "../../../api/problem-messages.ts";
import { languageStorageKey } from "../../../i18n/locale.ts";
import { messagesEn } from "../../../i18n/messages-en.ts";
import { messagesJa } from "../../../i18n/messages-ja.ts";
import { punchLabels } from "../../entities/attendance/index.ts";
import { roleLabels } from "../../entities/workspace/index.ts";
import { ApiError, customFetch, messageOf, selectedTenant, selectTenant } from "../../shared/api/index.ts";
import { currentLanguage, initialLanguage, setLanguage, t } from "../../shared/i18n/index.ts";
import { dateLabel, duration, monthLabel, timestamp, today, weekdayLabels } from "../../shared/lib/format/index.ts";

afterEach(async () => {
  await setLanguage("ja");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Japanese/English application language", () => {
  it("prioritises a valid saved choice, tolerates corrupt/unavailable storage", () => {
    expect(initialLanguage({ getItem: () => "ja" }, ["en-US"])).toBe("ja");
    expect(initialLanguage({ getItem: () => "en" }, ["ja-JP"])).toBe("en");
    expect(initialLanguage({ getItem: () => "invalid" }, ["en-US"])).toBe("en");
    expect(
      initialLanguage(
        {
          getItem: () => {
            throw new Error("denied");
          },
        },
        ["en-US"],
      ),
    ).toBe("en");
    expect(initialLanguage()).toBe("ja");
  });
  it("persists selection and still switches with unavailable storage", async () => {
    const write = vi.fn<(key: string, value: string) => void>();
    vi.stubGlobal("localStorage", { setItem: write });
    await setLanguage("en");
    expect(write).toHaveBeenCalledWith(languageStorageKey, "en");
    expect(currentLanguage()).toBe("en");
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("denied");
      },
    });
    await setLanguage("ja");
    expect(currentLanguage()).toBe("ja");
  });
  it("keeps sign-in and an active tenant usable when browser storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("blocked");
      },
      setItem: () => {
        throw new DOMException("blocked");
      },
    });
    expect(selectedTenant()).toBeNull();
    expect(() => selectTenant("active-company")).not.toThrow();
  });
  it("updates labels and interpolation while preserving user-provided text as data", async () => {
    expect(roleLabels().admin).toBe("管理者");
    await setLanguage("en");
    expect(roleLabels().admin).toBe("Administrator");
    expect(punchLabels().clock_in).toBe("Clock in");
    const input = "<img src=x onerror=alert(1)>株式会社 山田";
    expect(t("対象：{{value1}}", { value1: input })).toContain(input);
    expect(t("対象：{{value1}}", { value1: input })).not.toContain("{{");
  });
  it("localises dates/weekdays without changing JST dates or duration quantities", async () => {
    const instant = Date.UTC(2026, 11, 1, 15, 1, 2) / 1000;
    expect(dateLabel("2026-12-02")).toBe("12/2(水)");
    expect(dateLabel("0001-01-01")).toBe("1/1(月)");
    expect(monthLabel("2026-12")).toBe("2026年12月度");
    expect(timestamp(instant, "Asia/Tokyo")).toContain("12/2");
    await setLanguage("en");
    expect(dateLabel("2026-12-02")).toBe("Wed, Dec 2");
    expect(dateLabel("0001-01-01")).toBe("Mon, Jan 1");
    expect(weekdayLabels()).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(monthLabel("2026-12")).toBe("12/2026 payroll period");
    expect(timestamp(instant, "Asia/Tokyo")).toContain("12/2");
    expect(timestamp(instant, "Asia/Tokyo")).toContain("00:01:02");
    vi.useFakeTimers();
    vi.setSystemTime(instant * 1000);
    try {
      expect(today()).toBe("2026-12-02");
    } finally {
      vi.useRealTimers();
    }
    expect(duration(90061)).toBe("25:01:01");
  });
  it("translates stored errors at render time and never displays arbitrary server detail", async () => {
    const error = new ApiError(401, "INVALID_EMAIL_OR_PASSWORD");
    expect(messageOf(error)).toBe(problemMessages.INVALID_EMAIL_OR_PASSWORD);
    await setLanguage("en");
    expect(messageOf(error)).toBe(problemMessagesEn.INVALID_EMAIL_OR_PASSWORD);
    expect(messageOf(new Error("secret SQL password"))).not.toMatch(/secret|SQL|password|[ぁ-んァ-ヶ一-龠]/u);
    expect(messageOf(new ApiError(403, "unknown"))).toBe(t("この操作の権限がありません。"));
    expect(messageOf(new ApiError(400, "unknown_too_long"))).toBe(t("入力が文字数の上限を超えています。"));
    expect(messageOf(new ApiError(500, "__proto__"))).not.toMatch(/\[object|secret/);
  });
  it("explains missing leave prerequisites in both languages rather than suggesting a transient failure", async () => {
    for (const code of [
      "employment_not_effective",
      "workplace_not_configured",
      "work_system_not_configured",
      "calendar_not_effective",
    ] as const) {
      const error = new ApiError(409, code);
      expect(messageOf(error)).not.toBe(t("処理を完了できませんでした。時間をおいて再試行してください。"));
      await setLanguage("en");
      expect(messageOf(error)).toBe(problemMessagesEn[code]);
      expect(messageOf(error)).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
      await setLanguage("ja");
    }
  });
  it("sends language with the original mutation body, tenant and idempotency key", async () => {
    await setLanguage("en");
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const body = JSON.stringify({ name: "株式会社 山田", seconds: 3601 });
    await customFetch("/api/example", {
      method: "POST",
      body,
      tenantId: "tenant",
      headers: { "idempotency-key": "same-operation" },
    });
    const options = fetcher.mock.calls[0]![1]!;
    expect(options.body).toBe(body);
    expect(new Headers(options.headers).get("accept-language")).toBe("en");
    expect(new Headers(options.headers).get("x-kumibase-tenant")).toBe("tenant");
    expect(new Headers(options.headers).get("idempotency-key")).toBe("same-operation");
  });
  it("has complete nonempty catalogs and equal interpolation placeholders", () => {
    expect(Object.keys(messagesEn).toSorted((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(messagesJa).toSorted((a, b) => a.localeCompare(b)),
    );
    const placeholders = (value: string) =>
      [...value.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!).toSorted((a, b) => a.localeCompare(b));
    for (const [key, value] of Object.entries(messagesJa)) {
      const english = messagesEn[key as keyof typeof messagesEn];
      expect(english, key).toBeTruthy();
      expect(placeholders(english), key).toEqual(placeholders(value));
      expect(english.replaceAll("日本語", ""), key).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
    }
    expect(Object.keys(problemMessagesEn).toSorted((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(problemMessages).toSorted((a, b) => a.localeCompare(b)),
    );
    for (const value of Object.values(problemMessagesEn)) expect(value).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
  });
});
