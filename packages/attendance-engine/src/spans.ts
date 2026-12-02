import {
  addDays,
  atLocalTime,
  type Instant,
  type Interval,
  type LocalDate,
  localDateOf,
  type Seconds,
} from "@kumibase/datetime";

import type { DayContext, Punch, Warning } from "./types.ts";

export type WorkSpan = { start: Instant; end: Instant; breaks: Interval[] };
export type AttributedPiece = WorkSpan & { workDate: LocalDate };

// 同時刻の解釈は法律ではなく製品仕様LL-11.3。入力順では結果を変えない。
const eventOrder: readonly Punch["kind"][] = ["clock_out", "break_end", "break_start", "clock_in"];
type Session = { entered: Instant; pauses: Punch[] };

/** 出退勤を先に対応付け、その組の中だけで休憩記録を解釈する。未完了勤務は時間を作らない。 */
export function buildWorkSpans(punches: readonly Punch[]): { spans: WorkSpan[]; warnings: Warning[] } {
  const spans: WorkSpan[] = [];
  const warnings: Warning[] = [];
  for (const event of punches)
    if (!Number.isSafeInteger(event.at) || !eventOrder.includes(event.kind))
      throw new RangeError("punches require finite integer epoch seconds and a supported kind");
  let session: Session | undefined;
  const finish = (closedAt?: Instant) => {
    if (!session) return;
    const breaks: Interval[] = [];
    let began: Instant | undefined;
    for (const pause of session.pauses) {
      if (pause.kind === "break_start") {
        if (began === undefined) began = pause.at;
        else warnings.push({ code: "duplicate_break_start", at: pause.at });
      } else if (began === undefined) warnings.push({ code: "break_end_without_start", at: pause.at });
      else {
        breaks.push({ start: began, end: pause.at });
        began = undefined;
      }
    }
    if (closedAt === undefined) warnings.push({ code: "missing_clock_out", at: session.entered });
    else {
      if (began !== undefined) {
        breaks.push({ start: began, end: closedAt });
        warnings.push({ code: "break_not_ended", at: closedAt });
      }
      spans.push({ start: session.entered, end: closedAt, breaks });
    }
    session = undefined;
  };
  const ordered = punches.toSorted(
    (left, right) => left.at - right.at || eventOrder.indexOf(left.kind) - eventOrder.indexOf(right.kind),
  );
  for (const event of ordered) {
    if (event.kind === "clock_in") {
      finish();
      session = { entered: event.at, pauses: [] };
    } else if (event.kind === "clock_out") {
      if (session) finish(event.at);
      else warnings.push({ code: "clock_out_without_clock_in", at: event.at });
    } else if (session) session.pauses.push(event);
    else warnings.push({ code: "break_without_clock_in", at: event.at });
  }
  finish();
  return { spans, warnings };
}

/** 昭63基発1の継続勤務は始業日に帰属する。翌所定始業の扱いは未確定のため警告する。 */
export function attributeSpans(
  spans: readonly WorkSpan[],
  dayContext: (date: LocalDate) => DayContext,
  tzOffset: Seconds,
): { pieces: AttributedPiece[]; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const pieces = spans.map((span): AttributedPiece => {
    const workDate = localDateOf(span.start, tzOffset);
    const last = localDateOf(span.end - 1, tzOffset);
    let following = addDays(workDate, 1);
    while (following <= last) {
      const schedule = dayContext(following).schedule;
      const boundary = schedule && atLocalTime(following, schedule.start, tzOffset);
      if (boundary !== undefined && boundary < span.end) {
        warnings.push({ code: "continued_past_next_scheduled_start", date: workDate, at: boundary });
        break;
      }
      following = addDays(following, 1);
    }
    return { ...span, workDate };
  });
  return { pieces, warnings };
}
