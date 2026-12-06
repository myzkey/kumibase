import { readFile } from "node:fs/promises";

import { problemMessagesEn } from "../../apps/kumibase/src/api/problem-messages-en.ts";
import { problemMessages } from "../../apps/kumibase/src/api/problem-messages.ts";
import { auditMessagesEn } from "../../apps/kumibase/src/i18n/audit-messages-en.ts";
import { auditMessagesJa } from "../../apps/kumibase/src/i18n/audit-messages-ja.ts";
import { messagesEn } from "../../apps/kumibase/src/i18n/messages-en.ts";
import { messagesJa } from "../../apps/kumibase/src/i18n/messages-ja.ts";
import { messages as mcpMessages } from "../../apps/mcp/src/messages.ts";
import { compareJson, type JsonDifference } from "./json-comparison.ts";

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const paths = args.filter((arg) => !arg.startsWith("--") && arg !== "--");
const known = new Set(["--", "--json", "--keys", "--values", "--help"]);
const usage = `pnpm lint:i18n                           日英の画面・監査・APIエラー・MCP辞書を検査
pnpm lint:i18n left.json right.json       オブジェクトのキー順序を無視して値も比較
pnpm lint:i18n left.json right.json --keys キー構成と値の型だけを比較
--json                                   結果をJSONで出力（値は出力しない）`;
type Comparison = { name: string; differences: JsonDifference[] };

async function main(): Promise<number> {
  if (flags.has("--help")) {
    console.log(usage);
    return 0;
  }
  if (
    [...flags].some((flag) => !known.has(flag)) ||
    (paths.length !== 0 && paths.length !== 2) ||
    (flags.has("--keys") && flags.has("--values"))
  ) {
    console.error(usage);
    return 2;
  }
  const comparisons: Comparison[] = [];
  if (paths.length) {
    const values: unknown[] = [];
    for (const path of paths) {
      try {
        values.push(JSON.parse(await readFile(path, "utf8")));
      } catch {
        console.error(`JSONを読み込めません: ${path}`);
        return 2;
      }
    }
    comparisons.push({
      name: `${paths[0]} / ${paths[1]}`,
      differences: compareJson(values[0], values[1], { values: !flags.has("--keys") }),
    });
  } else {
    for (const [name, ja, en] of [
      ["ui", messagesJa, messagesEn],
      ["audit", auditMessagesJa, auditMessagesEn],
      ["api-errors", problemMessages, problemMessagesEn],
      ["mcp", mcpMessages.ja, mcpMessages.en],
    ] as const)
      comparisons.push({
        name,
        differences: compareJson(ja, en, { translations: true, values: flags.has("--values") }),
      });
  }
  const ok = comparisons.every((comparison) => comparison.differences.length === 0);
  if (flags.has("--json")) console.log(JSON.stringify({ ok, comparisons }, null, 2));
  else
    for (const comparison of comparisons) {
      if (!comparison.differences.length) console.log(`OK ${comparison.name}`);
      else
        for (const difference of comparison.differences)
          console.error(`${comparison.name}: ${difference.reason} ${difference.path}`);
    }
  return ok ? 0 : 1;
}
process.exitCode = await main();
