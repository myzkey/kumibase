---
title: Punching and attendance
description: Record work and actual breaks, retry uncertain saves and inspect daily/monthly classifications.
---
# Punching and attendance

## Record work and breaks

Open **Punch** in your own account and record **Clock in → Start break → End break → Clock out** as appropriate. The app uses time obtained from the server rather than relying solely on the device clock.

If punching is blocked, ask HR to check your employee link, employment period, employment terms, attendance assignment, rules, holiday calendar and workplace scope confirmation.

## When the connection is interrupted

Use the action to resend and verify the previous punch. It reuses the timestamp and key and returns the original record if already saved, including after reloading.

Do not compensate by repeatedly creating new punches or recreating an old action with the current time. If an old unsaved timestamp cannot be accepted directly, use a [correction request](./requests.md) to establish the facts. Continuous fully offline punching is not provided.

## Inspect daily and monthly records

Open your attendance or the attendance list and choose the employee, workplace and payroll month. Open a date to inspect work intervals, actual breaks and warnings. Durations display hours:minutes:seconds.

| Category | Meaning |
| --- | --- |
| Actual work | Recorded working time, separate from deemed annual-leave hours. |
| Overtime | Time classified as statutory overtime. |
| Night work | A time-band attribute that can overlap overtime or statutory holidays. |
| Statutory-holiday work | Work within the calendar day of a statutory holiday. |
| Recorded breaks | Breaks actually recorded through punches/corrections. |

Do not add all columns to obtain actual hours or wages. Reconcile overlapping attributes and premiums with payroll.

| Warning | Action |
| --- | --- |
| Missing clock-out/end-break or invalid sequence | Inspect originals and request a correction; do not invent times. |
| Missing scheduled-day record | Establish whether it was work, annual leave or another absence. |
| Insufficient breaks | Confirm actual breaks. Time that was worked cannot become a fictional break. |
| Work overlaps full-day leave/absence | HR must verify both facts. |
| Work requires month-boundary attribution | Outside current automated closing; reconcile through formal attendance administration. |

See [Hours, breaks and holidays](../legal/working-time.md) for primary sources.
