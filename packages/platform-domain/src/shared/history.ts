import { ValidationError } from "./errors.ts";
import { type CalendarDate, LIMITS } from "./values.ts";

export type HistoryEntry<T> = { readonly effectiveFrom: CalendarDate; readonly value: T };

/**
 * 版の履歴(値オブジェクト)。ある日の値は「その日以前で最新の版」(要件 3.3「過去を書き換えない」)。
 * - 版は適用開始日の昇順で、同じ日の版は持たない
 * - 追加できるのは、最後の版より後の日付の版だけ(過去の日の値は変わらない)
 */
export class EffectiveHistory<T> {
  private constructor(private readonly items: readonly HistoryEntry<T>[]) {}

  static start<T>(effectiveFrom: CalendarDate, value: T): EffectiveHistory<T> {
    return new EffectiveHistory([{ effectiveFrom, value }]);
  }

  /** 永続化された版から作り直す。並びと重複を検証する */
  static of<T>(entries: readonly HistoryEntry<T>[]): EffectiveHistory<T> {
    if (entries.length === 0) throw new ValidationError("history_empty");
    if (entries.length > LIMITS.historyEntries.max) throw new ValidationError("history_too_long");
    const sorted = entries.toSorted((a, b) => a.effectiveFrom.compareTo(b.effectiveFrom));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.effectiveFrom.equals(sorted[i - 1]!.effectiveFrom))
        throw new ValidationError("history_duplicate_date");
    }
    return new EffectiveHistory(sorted);
  }

  /** 新しい版を加えた履歴を返す。最後の版より後の日付に限る */
  append(effectiveFrom: CalendarDate, value: T): EffectiveHistory<T> {
    if (!effectiveFrom.isAfter(this.latest.effectiveFrom))
      throw new ValidationError("history_not_after_latest", "a new version must start after the latest version");
    if (this.items.length >= LIMITS.historyEntries.max) throw new ValidationError("history_too_long");
    return new EffectiveHistory([...this.items, { effectiveFrom, value }]);
  }

  /** その日に有効な値。最初の版より前なら null */
  on(date: CalendarDate): T | null {
    let found: T | null = null;
    for (const e of this.items) {
      if (e.effectiveFrom.isAfter(date)) break;
      found = e.value;
    }
    return found;
  }

  get first(): HistoryEntry<T> {
    return this.items[0]!;
  }

  get latest(): HistoryEntry<T> {
    return this.items.at(-1)!;
  }

  get entries(): readonly HistoryEntry<T>[] {
    return this.items;
  }
}
