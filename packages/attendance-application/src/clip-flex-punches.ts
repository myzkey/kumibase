import { buildWorkSpans, type Punch, type Warning } from "@kumibase/attendance-engine";
import { localDateOf, startOfLocalDay } from "@kumibase/datetime";

import type { WorkplaceEmploymentPeriod } from "./workplace-employment-periods.ts";
/** Civil-date workplace ownership. Original sessions and break defects are preserved as evidence. */
export function clipFlexPunches(
  punches: readonly Punch[],
  period: WorkplaceEmploymentPeriod,
  offset: number,
): { punches: Punch[]; warnings: Warning[] } {
  const built = buildWorkSpans(punches),
    from = startOfLocalDay(period.start, offset),
    to = period.end === "9999-12-31" ? Infinity : startOfLocalDay(period.end, offset) + 86400;
  const result: Punch[] = [];
  for (const span of built.spans) {
    let start = Math.max(from, span.start),
      end = Math.min(to, span.end);
    // A clipped session may begin or end during an existing break. Keep its actual-work bounds;
    // emitting break_start at clock_in would be reordered before clock_in by the engine.
    for (const pause of span.breaks) {
      if (pause.start <= start && pause.end > start) start = Math.min(end, pause.end);
      if (pause.end >= end && pause.start < end) end = Math.max(start, pause.start);
    }
    if (start >= end) continue;
    result.push({ kind: "clock_in", at: start });
    for (const pause of span.breaks) {
      const a = Math.max(start, pause.start),
        b = Math.min(end, pause.end);
      if (a < b) result.push({ kind: "break_start", at: a }, { kind: "break_end", at: b });
    }
    result.push({ kind: "clock_out", at: end });
  }
  const warnings = built.warnings.flatMap((w) => {
    if (w.at === undefined) return [];
    const affected = built.spans.find(
      (span) => span.start <= w.at! && w.at! <= span.end && span.start < to && span.end > from,
    );
    if (!affected && (w.at < from || w.at >= to)) return [];
    return [Object.assign({}, w, { date: localDateOf(Math.max(from, affected?.start ?? w.at), offset) })];
  });
  return { punches: result, warnings };
}
