import { createHash } from "node:crypto";

const ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ENOSPC",
  "EACCES",
  "EPERM",
  "EROFS",
  "ENOENT",
  "ENOTDIR",
  "ELOOP",
  "SQLITE_BUSY",
  "SQLITE_ERROR",
  "EADDRINUSE",
  "EMFILE",
  "ENFILE",
  "EIO",
  "SQLITE_LOCKED",
  "SQLITE_CONSTRAINT",
  "SQLITE_CONSTRAINT_UNIQUE",
  "SQLITE_CONSTRAINT_CHECK",
  "23505",
  "23503",
  "23514",
  "42501",
  "40001",
  "40P01",
  "55P03",
  "53300",
  "08006",
  "42P01",
  "42703",
  "28P01",
  "invalid_log_configuration",
  "invalid_log_directory",
  "unsafe_log_directory",
  "unsafe_log_file",
  "invalid_archive_key",
  "archive_object_too_large",
  "unsafe_archive_directory",
  "unsafe_archive_file",
  "conditional_archive_write_required",
  "immutable_archive_required",
  "unsafe_setup_token_file",
  "log_queue_full",
  "log_store_closed",
  "invalid_log_record",
  "runtime_log_record_too_large",
  "maintenance_failed",
  "audit_health_check_failed",
  "background_maintenance_failed",
]);
const SOURCE_FILES = new Set([
  "server.mjs",
  "entry-node.ts",
  "node-runtime-log.ts",
  "node-log-store.ts",
  "node-audit-archive.ts",
  "node-setup-token.ts",
  "http.ts",
  "response-validation.ts",
  "platform.ts",
  "unit-of-work.ts",
  "node.ts",
  "d1.ts",
]);
/** Only error classification and basename/line locations survive. Never serialize a message, SQL or full stack. */
export function safeNodeError(error: unknown) {
  const kinds: string[] = [],
    codes: string[] = [],
    frames: string[] = [],
    seen = new Set<unknown>();
  try {
    for (let current = error, depth = 0; current instanceof Error && depth < 8 && !seen.has(current); depth++) {
      seen.add(current);
      kinds.push(
        [
          "Error",
          "TypeError",
          "RangeError",
          "SyntaxError",
          "AggregateError",
          "ConflictError",
          "ValidationError",
        ].includes(current.name)
          ? current.name
          : "Error",
      );
      if ("code" in current && typeof current.code === "string" && ERROR_CODES.has(current.code))
        codes.push(current.code);
      if (ERROR_CODES.has(current.message)) codes.push(current.message);
      for (const line of (current.stack ?? "").split("\n").slice(1, 20)) {
        if (!/^\s+at /.test(line)) continue;
        const location = /[/\\]([a-z0-9_-]+\.(?:mjs|cjs|js|ts)):(\d{1,7}):(\d{1,7})\)?$/i.exec(line);
        if (location && SOURCE_FILES.has(location[1]!) && frames.length < 6)
          frames.push(`${location[1]}:${location[2]}:${location[3]}`);
      }
      current = current.cause;
    }
  } catch {
    /* Hostile getters and non-Error throws never turn into log content. */
  }
  const errorKinds = kinds.length ? kinds : ["NonError"];
  return {
    errorKinds,
    ...(codes.length ? { errorCodes: [...new Set(codes)] } : {}),
    ...(frames.length ? { errorFrames: frames } : {}),
    errorFingerprint: createHash("sha256")
      .update(JSON.stringify([errorKinds, codes, frames]))
      .digest("hex"),
  };
}
