---
title: Features
description: Attendance, leave, approvals, closing, payroll handoff and HR records supported by Kumibase.
---
# Features

Kumibase is self-hosted open-source attendance and HR software for small and medium-sized businesses in Japan. It records attendance and HR evidence; payroll amounts, tax, social insurance, expenses and IT asset management are outside its scope.

## Daily attendance and leave

| Feature | Behaviour |
| --- | --- |
| Punching | Clock in/out and start/end actual breaks using server time. Retry an uncertain save with the same idempotency key. |
| Daily/monthly attendance | Actual work, statutory overtime, night work, statutory-holiday work and break warnings. These categories can overlap. |
| Corrections | Add, change or void a punch through a request while retaining the original and decision history. |
| Approvals | One to five distinct approvers; the requester and subject employee cannot approve. |
| Annual paid leave | Planned grants, attendance-rate evidence, ordinary/proportionate entitlements, day/half-day/hour units, actual and reserved balances, and the five-day obligation. |
| Other leave/absences | Separate records for maternity, childcare, family care and other categories. Pay status and annual-leave attendance treatment are separate. |

A scheduled break does not deduct time that was actually worked. Missing breaks remain warnings.

## Administration and evidence

- Workplace scope confirmation; employment and fixed weekday schedules with effective-date history.
- Filed Article 36 agreements and versioned company conditions: ordinary/special daily limits, covered employees, holiday permission, days, daily hours and allowed time windows. Actual results are checked against those conditions.
- Closing/reopening with reasons, immutable input/result snapshots, rule versions and hashes.
- Payroll handoff in integer seconds, absence JSON, differences between closing versions and manually declared receipts.
- Employee and annual-leave registers in CSV; attendance CSV through the API. A complete wage ledger is not generated.
- Employment-notice templates and evidence of external delivery/receipt. The app does not itself complete delivery by showing a template.
- Retention inventories and holds without automatic deletion; audit records and role-based access.

## Limits to check before use

Read [Scope and limitations](./scope.md). The initial supported operation is Japan Standard Time, ordinary fixed schedules, eight hours/day and forty hours/week, and a fixed weekly statutory holiday. Scope confirmation is required before punching/closing. Agreement conditions currently allow one shared set per agreement, rather than multiple occupation-specific sets.

Annual-leave cancellation and attendance CSV are currently API features. The non-annual absence UI records days; an hourly API contract does not automatically determine legal eligibility. Agreement warnings do not imply email or push notifications. Uncertain calendar/day attribution blocks closing instead of being treated as zero. A special daily activation alone does not count as a month exceeding 45 overtime hours. Filings, actual notice delivery and payroll import remain external processes.

One-to-three-month flex supports reviewed settings, punches, full-cycle overtime/shortage projections, calendar scenarios, closing and payroll CSV. Check the [instructions and limits](./punch.md#flex-overtime-forecast) and [individual work restrictions and maternity conditions](./work-protection.md).
