import { maintenance } from "./server/maintenance.ts";

const command = process.argv[2] ?? "",
  file = process.argv[3];
try {
  if (process.argv.length > 4) throw new Error("unsupported_maintenance_option");
  const result = await maintenance(command, process.env.DATABASE_URL ?? "file:/data/kumibase.db", file, {
    ...(process.env.KUMIBASE_PG_BIN ? { pgBin: process.env.KUMIBASE_PG_BIN } : {}),
    ...(process.env.KUMIBASE_PERSONNEL_KEY ? { personnelKey: process.env.KUMIBASE_PERSONNEL_KEY } : {}),
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  // コマンド引数/接続文字列/pg_dumpのstderrには秘密がある場合があるため表示しない。
  const code = error instanceof Error && /^[a-z][a-z0-9_]{0,80}$/.test(error.message) ? error.message : "failed";
  process.stderr.write(`[kumibase] maintenance ${code}\n`);
  process.exitCode = 1;
}
