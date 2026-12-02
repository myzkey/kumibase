import { type CalendarDate, EffectiveHistory, ValidationError } from "@kumibase/platform-domain";

/** Only the effective projection changes. Repositories retain the original rows and append an overlay. */
export function correctFutureHistory<T>(
  history: EffectiveHistory<T>,
  target: CalendarDate,
  today: CalendarDate,
  replacement: T | null,
): EffectiveHistory<T> {
  if (!target.isAfter(today)) throw new ValidationError("revision_must_be_future");
  const index = history.entries.findIndex((entry) => entry.effectiveFrom.equals(target));
  if (index < 0) throw new ValidationError("future_setting_version_not_found");
  if (replacement === null && index === 0) throw new ValidationError("initial_setting_cancel_not_supported");
  return EffectiveHistory.of(
    history.entries.flatMap((entry, i) =>
      i !== index ? [entry] : replacement === null ? [] : [{ effectiveFrom: target, value: replacement }],
    ),
  );
}
