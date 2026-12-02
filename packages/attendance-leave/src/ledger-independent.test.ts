import { addDays } from "@kumibase/datetime";
import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { balanceOn, computeLedger, type Grant, type Usage } from "./ledger.ts";

const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
/** Independent oracle stores only whole hours, not the implementation's day/remainder buckets. */
function oracle(grants: Grant[], usages: Usage[], hpd: number, asOf: string) {
  const quantities = grants.map((grant) => ({ grant, hours: grant.days * hpd }));
  const cap = new Map<string, number>(),
    errors = [];
  for (const usage of usages.filter((u) => u.date <= asOf)) {
    const available = quantities.filter((q) => q.grant.date <= usage.date && usage.date < q.grant.expiresOn);
    const year = usage.date.slice(0, 4);
    if (usage.unit === "hours") {
      const amount = usage.hours!;
      if ((cap.get(year) ?? 0) + amount > 5 * hpd) {
        errors.push({ code: "hourly_cap_exceeded", usageId: usage.id });
        continue;
      }
      if (available.reduce((n, q) => n + q.hours, 0) < amount) {
        errors.push({ code: "insufficient_balance", usageId: usage.id });
        continue;
      }
      let left = amount;
      for (const q of available) {
        const taken = Math.min(left, q.hours);
        q.hours -= taken;
        left -= taken;
      }
      cap.set(year, (cap.get(year) ?? 0) + amount);
    } else {
      const first = available.find((q) => q.hours >= hpd);
      if (!first) {
        errors.push({ code: "insufficient_balance", usageId: usage.id });
        continue;
      }
      first.hours -= hpd;
    }
  }
  const active = quantities.filter((q) => q.grant.date <= asOf && asOf < q.grant.expiresOn);
  return {
    errors,
    balance: {
      days: active.reduce((n, q) => n + Math.floor(q.hours / hpd), 0),
      hours: active.reduce((n, q) => n + (q.hours % hpd), 0),
    },
  };
}
describe("時間数量による独立した年休台帳監査", () => {
  for (const hoursPerDay of [1, 4, 7, 8, 24])
    it(`1日${hoursPerDay}時間で繰越・失効・年上限・将来予約を時間量oracleと照合する`, () => {
      const grants = [2025, 2026, 2027].map((year, i) => ({
        id: `g${year}`,
        date: `${year}-01-01`,
        days: 10 + i,
        expiresOn: `${year + 2}-01-01`,
      }));
      const usages: Usage[] = Array.from({ length: 60 }, (_, i) =>
        i % 4 === 0
          ? { id: `u${i}`, date: addDays("2025-01-01", i * 24), unit: "day" }
          : { id: `u${i}`, date: addDays("2025-01-01", i * 24), unit: "hours", hours: 1 + ((i * 13) % hoursPerDay) },
      );
      const params = {
        grants,
        usages,
        hoursPerDay,
        unitHours: 1,
        rules,
        yearStarts: ["2025-01-01", "2026-01-01", "2027-01-01", "2028-01-01"],
      };
      for (const asOf of ["2025-01-01", "2025-12-31", "2026-06-15", "2027-01-01", "2028-12-31"]) {
        const expected = oracle(grants, usages, hoursPerDay, asOf),
          actual = computeLedger({ ...params, asOf });
        expect(balanceOn(actual, asOf), asOf).toEqual(expected.balance);
        expect(actual.errors, asOf).toEqual(expected.errors);
        expect(actual.reservations.length, asOf).toBe(usages.filter((u) => u.date > asOf).length);
      }
    });
});
