import { requireInteger, RuleViolation } from "./validation.ts";

/** 整数秒の半開区間。空区間も表現するが、逆転した記録を補正して受け入れない。 */
export class TimeRange {
  readonly seconds: number;
  constructor(
    readonly start: number,
    readonly end: number,
  ) {
    requireInteger(start, "start", -Number.MAX_SAFE_INTEGER);
    requireInteger(end, "end", start);
    this.seconds = requireInteger(end - start, "duration", 0);
    Object.freeze(this);
  }

  intersection(other: TimeRange): TimeRange | null {
    const start = Math.max(this.start, other.start);
    const end = Math.min(this.end, other.end);
    return start < end ? new TimeRange(start, end) : null;
  }

  /** 重複や接する区間を統合し、同じ1秒を二度数えない。元の配列は変更しない。 */
  static union(ranges: readonly TimeRange[]): TimeRange[] {
    const merged: TimeRange[] = [];
    for (const range of ranges
      .filter((entry) => entry.seconds > 0)
      .toSorted((a, b) => a.start - b.start || a.end - b.end)) {
      const tail = merged.at(-1);
      if (!tail || tail.end < range.start) merged.push(range);
      else merged[merged.length - 1] = new TimeRange(tail.start, Math.max(tail.end, range.end));
    }
    return merged;
  }

  exclude(cuts: readonly TimeRange[]): TimeRange[] {
    const result: TimeRange[] = [];
    let cursor = this.start;
    for (const cut of TimeRange.union(cuts)) {
      const overlap = this.intersection(cut);
      if (!overlap) continue;
      if (cursor < overlap.start) result.push(new TimeRange(cursor, overlap.start));
      cursor = overlap.end;
    }
    if (cursor < this.end) result.push(new TimeRange(cursor, this.end));
    return result;
  }

  splitAt(boundaries: readonly number[]): TimeRange[] {
    for (const point of boundaries) if (!Number.isSafeInteger(point)) throw new RuleViolation("invalid_split_boundary");
    const points = [...new Set(boundaries)]
      .filter((point) => this.start < point && point < this.end)
      .toSorted((a, b) => a - b);
    return [this.start, ...points]
      .map((start, index) => new TimeRange(start, points[index] ?? this.end))
      .filter((range) => range.seconds > 0);
  }
}
