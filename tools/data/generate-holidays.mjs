import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// 内閣府のShift_JIS原本CSVを固定入力にする。生成時のネットワークアクセスは行わない。
const root = new URL("../../", import.meta.url);
const source = readFileSync(new URL("packages/jp/data/national-holidays.csv", root));
const provenance = JSON.parse(readFileSync(new URL("packages/jp/data/national-holidays-source.json", root), "utf8"));
const sourceHash = createHash("sha256").update(source).digest("hex");
if (
  provenance.sha256 !== sourceHash ||
  provenance.url !== "https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv" ||
  !/^\d{4}-\d{2}-\d{2}$/.test(provenance.retrievedOn)
)
  throw new Error("holiday input does not match its acquisition record");
const rows = new TextDecoder("shift_jis", { fatal: true }).decode(source).trim().split(/\r?\n/);
if (rows.shift() !== "国民の祝日・休日月日,国民の祝日・休日名称")
  throw new Error("unexpected Cabinet Office CSV header");
const dates = new Set();
const years = new Map();
for (const row of rows) {
  const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2}),.+$/.exec(row);
  if (!match) throw new Error(`invalid holiday row: ${row}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) !== iso || dates.has(iso))
    throw new Error(`invalid/duplicate holiday: ${iso}`);
  dates.add(iso);
  years.set(year, [...(years.get(year) ?? []), month * 100 + day]);
}
const yearNumbers = [...years.keys()].toSorted((a, b) => a - b);
if (yearNumbers.length === 0 || yearNumbers.at(-1) - yearNumbers[0] + 1 !== yearNumbers.length)
  throw new Error("holiday years must be complete and contiguous");
const result = `// Generated from Cabinet Office CSV by tools/data/generate-holidays.mjs. Do not edit.
// Source: https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv
// Kumibase processed the CSV into a year index. Attribution/terms: ../data/readme.md
// CSV SHA-256: ${sourceHash}
export const NATIONAL_HOLIDAY_SOURCE = {
  retrievedOn: "${provenance.retrievedOn}",
  sha256: "${sourceHash}",
  rows: ${dates.size},
} as const;
export const HOLIDAY_COVERAGE = { start: "${yearNumbers[0]}-01-01", end: "${yearNumbers.at(-1)}-12-31" } as const;
/** 各年の月日を month * 100 + day で索引化。名称はCSVに保持する。 */
export const NATIONAL_HOLIDAYS: Readonly<Record<number, readonly number[]>> = ${JSON.stringify(Object.fromEntries([...years].map(([y, days]) => [y, days.toSorted((a, b) => a - b)])), null, 2)};
`;
// 整形済みの成果物とも比較できるよう、同じformatterを使用する。
const { format } = await import("oxfmt");
const formatterConfig = JSON.parse(readFileSync(new URL(".oxfmtrc.json", root), "utf8"));
delete formatterConfig.$schema;
delete formatterConfig.ignorePatterns;
const formatted = (await format("national-holidays-data.ts", result, formatterConfig)).code;
const output = new URL("packages/jp/src/national-holidays-data.ts", root);
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== formatted)
    throw new Error("holiday data is stale; run node tools/data/generate-holidays.mjs");
} else writeFileSync(output, formatted);
console.log(`Cabinet Office: ${dates.size} dates, ${yearNumbers[0]}–${yearNumbers.at(-1)}`);
