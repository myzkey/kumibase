---
title: Leave and absences
description: Annual-leave grants, balances, hourly agreements, five-day obligations and other absence records.
---
# Leave and absences

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

Annual paid leave and maternity, childcare, family-care and other absences are separate records. Do not use an annual-leave request as a substitute for statutory absence administration.

## Grants and balances

In leave management, choose an employee and reference date to inspect planned grants, usage, balances and obligations. HR/admin users verify total working days, days treated as attendance and evidence before recording a grant. Ordinary/proportionate entitlement is checked against scheduled hours/days; grants below the required statutory amount are rejected. Current operation uses hire-date-based grants.

A planned grant is not a completed grant. Operators must review outstanding plans rather than assume an automatic grant/notification job runs. This does not mean the legal entitlement begins only when an operator completes the process.

![HR leave management with employee, reference date and annual-leave grant form](/screenshots/en/leave-management.png)

1. Select the employee and reference date, then inspect grant plans and history further down the page.
2. For a due grant, confirm the grant date and days, enter all working days and days counted as attended for the relevant period, and record the evidence/reason.
3. Choose **Review and grant**, confirm success and inspect grant history and the balance. Do not submit the example’s defaults or empty fields.

If employment settings are missing, follow the employee-register link and configure the conditions effective on the target date. Missing configuration cannot be fixed by inventing a leave balance.

| Display | Interpretation |
| --- | --- |
| Actual balance | Grants, usage and expiry through the selected date. |
| Balance after reservations | Future allocations and expiry through the displayed future date; check that date. |
| Obligation | Deadline, required days, actual qualifying days and remainder. |
| Outstanding grant plan | Attendance-rate and other evidence still needs review. |

Future reservations do not count as actual fulfilment of the five-day obligation. Cancellation retains original records. Historical hourly usage is not invalidated merely by today's scheduled hours.

## Request annual paid leave

From requests/approvals choose annual paid leave, date, day/half-day/hour unit, required hours and reason. Approval checks balance, the schedule on that date and overlapping leave/full-day absences.

Hourly leave requires an effective labour-management agreement reference, annual origin and hours equivalent to one day. Non-working/scheduled holiday dates cannot consume annual leave. Specific half-day/hourly time bands and employee wishes must also be checked under company rules.

Register the agreement's acquisition increment. A two-hour increment rejects one-hour requests. Hours equivalent to a day round scheduled actual hours up to the next whole hour, but the increment itself cannot exceed actual scheduled hours. Averaging different weekday schedules is outside the current automated operation. An unknown historical increment blocks hourly use rather than guessing one hour. Future settings do not repair unknown historical agreements; verify originals and use controlled migration without deleting history to force a balance.

The five-day obligation uses the statutory entitlement. A company top-up from seven proportionate days to ten total days alone does not trigger that obligation.

Cancellation of already recorded leave is currently available through the [API](../developers/index.mdx), with an HR/admin reason and reopening first if closed.

## Other absences

HR records these separately after checking eligibility, periods and company rules. The screen records days.

| Examples | Separate checks |
| --- | --- |
| Maternity, childcare, birth-time childcare, family-care leave | Eligibility, application, period, return; benefits/social insurance are separate. |
| Child nursing and family-care short leave | Eligible family members, reason, annual period and remaining allowance. |
| Menstrual, special company and private sickness leave | Legal/company conditions and pay treatment. |
| Work-related injury/illness and employer-caused suspension | Cause, annual-leave attendance-rate treatment, allowances/compensation. |

Paid/unpaid status differs from deemed attendance, denominator exclusion or ordinary absence for annual-leave attendance rates. Statutory deemed attendance is handled separately from company additions. These records do not consume annual-leave balances.

The app does not fully determine every statutory eligibility, limit, application deadline, exclusion, pay or benefit amount. Payroll CSV v2 carries the closed version's absence types, periods, units and pay status in JSON for external reconciliation. See [Legal sources for leave](../legal/leave.md).


See [individual work restrictions and maternity conditions](./work-protection.md) for birth-date changes, early return, requested restrictions and hourly absence contract treatment.
