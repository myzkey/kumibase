import type { CivilTime } from "@kumibase/attendance-application";
import { ValidationError } from "@kumibase/platform-domain";

// 実行環境の純粋な書式だけをキャッシュする。リクエスト・テナント・ctx は保持しない。
const formatters = new Map<string, { date: Intl.DateTimeFormat; offset: Intl.DateTimeFormat }>();
function formats(timeZone: string) {
  let value = formatters.get(timeZone);
  if (!value) {
    value = {
      date: new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
      offset: new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }),
    };
    if (formatters.size >= 32) {
      const oldest = formatters.keys().next().value;
      if (oldest !== undefined) formatters.delete(oldest);
    }
    formatters.set(timeZone, value);
  }
  return value;
}
/** Date・Intl はこの実行環境のアダプタに閉じ、業務層には暦日と秒だけを返す。 */
export const civilTime: CivilTime = {
  dateAt(instant, timeZone) {
    const parts = formats(timeZone).date.formatToParts(instant * 1000);
    const part = (kind: string) => {
      const found = parts.find((p) => p.type === kind);
      if (!found) throw new ValidationError("invalid_time_zone");
      return found.value;
    };
    return `${part("year")}-${part("month")}-${part("day")}`;
  },
  offsetAt(instant, timeZone) {
    const offset = formats(timeZone)
      .offset.formatToParts(instant * 1000)
      .find((p) => p.type === "timeZoneName")?.value;
    if (offset === "GMT") return 0;
    const parsed = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offset ?? "");
    if (!parsed) throw new ValidationError("unsupported_time_zone_offset");
    return (parsed[1] === "-" ? -1 : 1) * (Number(parsed[2]) * 3600 + Number(parsed[3]) * 60 + Number(parsed[4] ?? 0));
  },
};
