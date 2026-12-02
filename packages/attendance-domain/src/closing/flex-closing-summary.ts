import type { FlexMonthSummary, FlexResult } from "@kumibase/attendance-engine";
import { ValidationError } from "@kumibase/platform-domain";

import { WorkDuration } from "../shared/values.ts";

const KEYS = ["actualSeconds", "leaveSeconds", "legalFrameSeconds", "contractSeconds", "overtimeSeconds"] as const;
export class FlexMonthTotals {
  private constructor(
    private readonly durations: Readonly<Record<(typeof KEYS)[number], WorkDuration>>,
    readonly legalFrameNumerator: number | null,
  ) {}
  static of(value: FlexMonthSummary): FlexMonthTotals {
    const numerator = value.legalFrameNumerator ?? null;
    if (numerator !== null && (!Number.isSafeInteger(numerator) || numerator < 0 || numerator > WorkDuration.MAX * 7))
      throw new ValidationError("invalid_flex_frame_numerator");
    return new FlexMonthTotals(
      {
        actualSeconds: WorkDuration.ofSeconds(value.actualSeconds),
        leaveSeconds: WorkDuration.ofSeconds(value.leaveSeconds),
        legalFrameSeconds: WorkDuration.ofSeconds(value.legalFrameSeconds),
        contractSeconds: WorkDuration.ofSeconds(value.contractSeconds),
        overtimeSeconds: WorkDuration.ofSeconds(value.overtimeSeconds),
      },
      numerator,
    );
  }
  get(key: (typeof KEYS)[number]): WorkDuration {
    return this.durations[key];
  }
  toJSON(): FlexMonthSummary {
    return {
      ...(this.legalFrameNumerator === null ? {} : { legalFrameNumerator: this.legalFrameNumerator }),
      actualSeconds: this.durations.actualSeconds.seconds,
      leaveSeconds: this.durations.leaveSeconds.seconds,
      legalFrameSeconds: this.durations.legalFrameSeconds.seconds,
      contractSeconds: this.durations.contractSeconds.seconds,
      overtimeSeconds: this.durations.overtimeSeconds.seconds,
    };
  }
}
/** 締め後も後続月の計算に必要な情報を失わない、フレックスの集計の写し。 */
export class FlexClosingSummary {
  private constructor(
    readonly summary: FlexMonthTotals,
    readonly settlementContract: WorkDuration | null,
    readonly monthlyAverageFrame: WorkDuration | null,
    readonly withinStatutoryExcess: WorkDuration,
    readonly shortage: WorkDuration,
    readonly settlementClosed: boolean,
  ) {}
  static of(value: FlexResult): FlexClosingSummary {
    const summary = FlexMonthTotals.of(value.summary);
    for (const key of ["actualSeconds", "leaveSeconds", "legalFrameSeconds", "contractSeconds"] as const)
      if (WorkDuration.ofSeconds(value[key]).seconds !== summary.get(key).seconds)
        throw new ValidationError("flex_summary_mismatch");
    const excess = WorkDuration.ofSeconds(value.withinStatutoryExcessSeconds),
      shortage = WorkDuration.ofSeconds(value.shortageSeconds);
    if (
      typeof value.settlementClosed !== "boolean" ||
      (excess.seconds > 0 && shortage.seconds > 0) ||
      (!value.settlementClosed && (excess.seconds > 0 || shortage.seconds > 0))
    )
      throw new ValidationError("invalid_flex_settlement");
    return new FlexClosingSummary(
      summary,
      value.settlementContractSeconds === undefined ? null : WorkDuration.ofSeconds(value.settlementContractSeconds),
      value.monthlyAverageFrameSeconds === null ? null : WorkDuration.ofSeconds(value.monthlyAverageFrameSeconds),
      excess,
      shortage,
      value.settlementClosed,
    );
  }
  toJSON(): FlexResult {
    const summary = this.summary.toJSON();
    return {
      actualSeconds: summary.actualSeconds,
      leaveSeconds: summary.leaveSeconds,
      legalFrameSeconds: summary.legalFrameSeconds,
      contractSeconds: summary.contractSeconds,
      summary,
      ...(this.settlementContract ? { settlementContractSeconds: this.settlementContract.seconds } : {}),
      monthlyAverageFrameSeconds: this.monthlyAverageFrame?.seconds ?? null,
      withinStatutoryExcessSeconds: this.withinStatutoryExcess.seconds,
      shortageSeconds: this.shortage.seconds,
      settlementClosed: this.settlementClosed,
    };
  }
}
