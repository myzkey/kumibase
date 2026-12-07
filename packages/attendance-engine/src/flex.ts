import { type LocalDate, type Seconds } from "@kumibase/datetime";

import type { FlexResult, FlexSettlement, Warning } from "./types.ts";

export type FlexParams = {
  settlement: FlexSettlement;
  frameBasis: "statutory" | "scheduled_days";
  contractSeconds?: Seconds;
  settlementContractSeconds?: Seconds;
  carriedShortageSeconds?: Seconds;
  /** 期間の暦日数 */
  calendarDays: number;
  averageCalendarDays?: number;
  /** 期間の所定労働日数(frameBasis が scheduled_days のとき使う) */
  scheduledWorkdays: number;
  /** 週の法定労働時間(1か月清算の特例措置対象事業場は44時間) */
  weeklyLimit: Seconds;
  dailyLimit: Seconds;
  multiMonthWeeklyAverageLimit: Seconds;
  actualSeconds: Seconds;
  leaveSeconds: Seconds;
  lastDate: LocalDate;
};

/**
 * フレックスタイム制の1か月分の集計(労基法32条の3、平30.9.7 基発0907第1号 第1の7)。
 *
 * 時間外労働は「実労働時間」で判定し、有給休暇などのみなし時間は含めない。
 * 所定総労働時間に対する過不足(賃金の清算)には、みなし時間を含める。
 *
 * 清算期間が1か月を超える場合:
 * - 各月: 週平均50時間(50h × 暦日数 ÷ 7)を超えた分を、その月の時間外とする
 * - 最終月: 上に加えて、清算期間全体で法定の総枠を超えた分から、各月で時間外とした分を除いた残りを時間外とする
 */
export function calculateFlexMonth(p: FlexParams): {
  result: FlexResult;
  overtimeSeconds: Seconds;
  warnings: Warning[];
} {
  const { settlement: cycle } = p;
  const closed = cycle.index + 1 === cycle.months;
  const multiple = cycle.months !== 1;
  const warnings: Warning[] = [];
  const frameWarning = (contract: number, frame: number) => {
    warnings.push({
      code: "flex_frame_exceeds_legal",
      date: p.lastDate,
      detail: { contractSeconds: contract, legalFrameSeconds: frame },
    });
  };
  const safeQuantity = (value: number, message: string): bigint => {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(message);
    return BigInt(value);
  };
  const frameNumerator =
    p.frameBasis === "scheduled_days"
      ? safeQuantity(p.scheduledWorkdays, "invalid flex legal frame") *
        safeQuantity(p.dailyLimit, "invalid flex legal frame") *
        7n
      : safeQuantity(p.weeklyLimit, "invalid flex legal frame") *
        safeQuantity(p.calendarDays, "invalid flex legal frame");
  let previousNumerator = 0n;
  let previousWholeSeconds = 0n;
  for (const month of cycle.prior) {
    if (month.legalFrameNumerator === undefined)
      throw new RangeError("exact flex frame history is required; recalculate prior months");
    previousNumerator += safeQuantity(
      month.legalFrameNumerator,
      "exact flex frame history is required; recalculate prior months",
    );
    previousWholeSeconds += safeQuantity(month.legalFrameSeconds, "invalid flex frame history");
  }
  const combinedNumerator = previousNumerator + frameNumerator;
  if (combinedNumerator > BigInt(Number.MAX_SAFE_INTEGER) || previousWholeSeconds !== previousNumerator / 7n)
    throw new RangeError("flex frame history does not match its exact numerator");
  // 分母7のまま清算期間を合算する。当月への整数秒配賦は累積枠の差を取る。
  const settlementFrame = Number(combinedNumerator / 7n);
  const monthFrame = settlementFrame - Number(previousNumerator / 7n);
  let monthContract = p.contractSeconds ?? monthFrame;
  if (!multiple) {
    if (monthContract > monthFrame) {
      frameWarning(monthContract, monthFrame);
      monthContract = monthFrame;
    }
    monthContract = Math.min(monthFrame, monthContract + (p.carriedShortageSeconds ?? 0));
  }
  const history = cycle.prior.reduce(
    (sum, month) => ({
      actual: sum.actual + month.actualSeconds,
      credited: sum.credited + month.actualSeconds + month.leaveSeconds,
      overtime: sum.overtime + month.overtimeSeconds,
      contract: sum.contract + month.contractSeconds,
    }),
    { actual: 0, credited: 0, overtime: 0, contract: 0 },
  );
  const averageFrame = multiple
    ? Math.floor((p.multiMonthWeeklyAverageLimit * (p.averageCalendarDays ?? p.calendarDays)) / 7)
    : null;
  const thisMonthExcess = Math.max(0, p.actualSeconds - (averageFrame ?? monthFrame));
  const overtime =
    multiple && closed
      ? Math.max(thisMonthExcess, history.actual + p.actualSeconds - settlementFrame - history.overtime)
      : thisMonthExcess;
  let shortage = 0;
  let ordinaryExcess = 0;
  if (closed) {
    let contract = p.settlementContractSeconds ?? history.contract + monthContract;
    if (multiple && contract > settlementFrame) {
      frameWarning(contract, settlementFrame);
      contract = settlementFrame;
    }
    const credited = history.credited + p.actualSeconds + p.leaveSeconds;
    shortage = Math.max(0, contract - credited);
    ordinaryExcess = Math.max(0, credited - history.overtime - overtime - contract);
  }
  const summary = {
    legalFrameNumerator: Number(frameNumerator),
    actualSeconds: p.actualSeconds,
    leaveSeconds: p.leaveSeconds,
    legalFrameSeconds: monthFrame,
    contractSeconds: monthContract,
    overtimeSeconds: overtime,
  };
  return {
    overtimeSeconds: overtime,
    warnings,
    result: {
      ...(p.settlementContractSeconds === undefined ? {} : { settlementContractSeconds: p.settlementContractSeconds }),
      legalFrameSeconds: monthFrame,
      contractSeconds: monthContract,
      actualSeconds: p.actualSeconds,
      leaveSeconds: p.leaveSeconds,
      monthlyAverageFrameSeconds: averageFrame,
      withinStatutoryExcessSeconds: ordinaryExcess,
      shortageSeconds: shortage,
      settlementClosed: closed,
      summary,
    },
  };
}
