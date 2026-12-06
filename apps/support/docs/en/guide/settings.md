---
title: Work rules and future settings
description: Effective-date settings, future amendments/cancellations and versioned Article 36 company conditions.
---
# Work rules and future settings

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

Calculations use history effective on the target date rather than overwrite past conditions with today's values.

![Work rule settings form with the effective date, week start, closing day and holidays](/screenshots/en/work-rules.png)

In **Settings**, select the workplace and effective date in the work-rule form. Reconcile values with company rules and choose **Save**. Configure the holiday calendar too. Confirm the saved status, then select the target date again to inspect the stored settings. The screenshot was taken after the initial settings were saved and shows the next future effective date. The initially fixed week start and closing day cannot be changed.

| Level | Main settings |
| --- | --- |
| Workplace | Time zone, rules, week origin, closing day, statutory holiday, calendar, Article 36 agreement. |
| Working-time system | Common times/planned breaks or fixed weekday patterns. |
| Employee | Employment conditions, workplace/department, attendance assignment, grant classification, hourly-leave agreement. |
| Individual date | Future scheduled work/non-work day; not a formal statutory-holiday transfer. |

This is not a generic hierarchical rule engine. Verify initial week/payroll origins against actual rules because arbitrary later migration is unsupported.

## Add, amend or cancel a future version

Choose a future effective date for an existing setting. Rules, assignments and systems have payroll/boundary constraints. Applied/past settings and closed months cannot be changed. If scheduled quantities/weekdays affect leave eligibility, create a new system and switch through a future assignment; do not silently amend a referenced system's contractual quantities.

To amend a future rule/calendar/assignment, select its existing start date and enter the reason for correcting that same-date future version. Leave that reason empty when adding a new version. Common-time systems can be amended from the future-settings form; weekday quantity changes use a new system/assignment. After saving, recheck the selected date because defaults may change.

To cancel, select setting type, target, future start date and reason. Cancellation of today's/past/closed settings or the first version is rejected; consider a pre-effective same-date correction for an erroneous first version. Changes/cancellations append history rather than erase original values. A stale concurrent update is rejected; reload history.

These safeguards do not complete legal work-rule preparation, employee consultation, filing or communication. See [Articles 89, 90 and 106](../legal/records.md).

## Article 36 company conditions

In settings or closing, register/select the filed agreement, then save daily/holiday/coverage conditions. Monthly/annual caps alone are insufficient.

| Field | Content |
| --- | --- |
| Ordinary daily limit | Daily overtime; `03:30` means 3 h 30 min, `00:00` permits none. |
| Special daily limit | Where the filed special clause provides it; at least the ordinary value, with activation evidence when used. |
| Coverage | All workplace employees or an explicit selection. |
| Statutory-holiday work | Permission, maximum days in the agreement month and maximum hours per day. |
| Allowed holiday windows | Up to eight calendar-day intervals; empty, reversed or overlapping intervals are rejected. |
| Original/reason | Original agreement name/version/storage reference and reason for this registration/change. |

Use hours:minutes:seconds. Split overnight windows, such as `00:00–05:00` and `22:00–24:00`. Actual breaks are excluded from work. Monthly/annual overtime caps may be zero and remain separate from holiday permission.

Months with overtime/statutory-holiday work cannot close without conditions. The app compares coverage, daily values and holiday conditions with actual work; settings cannot raise statutory limits.

History retains earlier values, original references, reasons, actors and times. The original file itself is not uploaded. Only one shared set per agreement is supported; do not flatten occupation-specific conditions into a convenient common value.

These versions differ from future effective-date settings above. A change affecting a closed period is rejected until affected closings are reopened. Then review/re-close. See [Legal basis and evaluation scope](../legal/overtime.md).

For one-month flex settings, evidence and supported limits, see [Flex forecasts](./punch.md#one-month-flex-overtime-forecast).
