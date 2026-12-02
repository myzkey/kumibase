import { expect, it } from "vitest";

import { civilTime } from "./timezone.ts";
it("地域の暦日とオフセットを解決し、夏時間によるオフセットの差を保持する", () => {
  const jan = Date.UTC(2026, 0, 1) / 1000,
    jul = Date.UTC(2026, 6, 1) / 1000;
  expect(civilTime.dateAt(jan - 1, "Asia/Tokyo")).toBe("2026-01-01");
  expect(civilTime.dateAt(jan - 1, "UTC")).toBe("2025-12-31");
  expect(civilTime.offsetAt(jan, "Asia/Tokyo")).toBe(32400);
  expect(civilTime.offsetAt(jan, "UTC")).toBe(0);
  expect(civilTime.offsetAt(jan, "America/New_York")).toBe(-18000);
  expect(civilTime.offsetAt(jul, "America/New_York")).toBe(-14400);
});
