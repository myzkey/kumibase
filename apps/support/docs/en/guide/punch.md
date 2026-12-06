---
title: Punching and attendance
description: Record work and actual breaks, retry uncertain saves and inspect daily/monthly classifications.
---
# Punching and attendance

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

## Record work and breaks

Open **Punch** in your own account and record **Clock in → Start break → End break → Clock out** as appropriate. The app uses time obtained from the server rather than relying solely on the device clock.

If punching is blocked, ask HR to check your employee link, employment period, employment terms, attendance assignment, rules, holiday calendar and workplace scope confirmation.

## Follow the screen

![Employee punch screen before work, with Clock in available](/screenshots/en/punch-ready.png)

1. Choose **Clock in** once when work starts.
2. Confirm the success message and that **Start break** and **Clock out** become available.
3. Choose **Start break** when the actual break starts and **End break** when it ends.
4. Choose **Clock out** when work finishes and confirm it was recorded.

![Working state after clock-in, with Start break and Clock out available](/screenshots/en/punch-working.png)

Available buttons follow the recorded punch sequence. If an action is unavailable, inspect the records rather than substitute a different punch.

![Mobile-width employee punch screen during work](/screenshots/en/punch-mobile.png)

The mobile flow uses the same sequence. Use the navigation above the content to open **My attendance** or **Requests & approvals**.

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

![My attendance monthly table showing daily hours and warnings](/screenshots/en/attendance-month.png)

Choose a month and select a date button to open daily details. Close the dialog with its close button or `Esc`. Review missing scheduled-day records and other warnings as well as the totals; open requests/approvals when a correction is needed.

## One-month flex overtime forecast

In **Settings → Work system type → Flex time (one-month settlement)**, enter contract hours, standard daily hours and references to the agreement and work rules. Confirm eligibility, employee control of start/end times, and no shortage carry-over. Assign the system from the first day of a payroll period. Switching an employee already assigned to fixed hours to another system kind is not currently supported.

Initial scope is JST, the 40-hour statutory weekly calendar frame, one-month settlement, a constant contract of more than zero and at most 160 hours per period, and standard daily hours in whole minutes. The 160-hour maximum is a **product restriction** that also covers shorter periods. Multi-month settlement, the special scheduled-days frame, hourly leave/absence, joining or leaving mid-period and shortage carry-over are excluded. Administer core-time and other company rules separately. **Automated flex closing and payroll CSV export remain unavailable**, including a workplace closing that contains a flex employee.

Employees open **My attendance**; HR opens **Attendance** and chooses the employee and payroll month. The forecast appears above the monthly table for flex employees.

![One-month flex attendance calendar showing recorded work, plans, missing punches, holidays and projected overtime and shortfall](/screenshots/en/flex-forecast.png)

| Display | Meaning |
| --- | --- |
| Projected statutory overtime | Recorded plus planned actual work exceeding the period’s statutory frame |
| Remaining statutory frame | Based on actual work so far; not permission to work those hours |
| Work needed for the contract | Contract minus actual work and past/current/future approved annual-leave credit |
| Projected contract shortfall | Contract hours still unmet after planned work and approved leave |

Defaults use the actual pace on completed scheduled workdays, with half-day leave adjusting the workday fraction. If no work has been recorded, standard daily hours are used. Forecasts are available from the first day, independently of the Article 36 warning that waits seven elapsed days. While visible, the panel refreshes every minute. **Recalculate forecast** and **Reset to recorded pace** also obtain a current calculation.

1. Select a date in **Attendance calendar**. Recorded work appears above future planned work. Text and color identify today, scheduled/statutory holidays, annual leave, absences and missing punches. Past dates are read-only; recorded holiday work remains visible.
2. Open an editable date from today onward and enter planned actual work as hours:minutes:seconds, excluding breaks. **Today’s field is additional work from now**, not the entire day again.
3. Choose **Apply plan and recalculate** to compare overtime and shortfall. Scenarios do not save plans or modify punches, requests, leave or confirmed records. Reloading returns to the default forecast.

Calendar cells show hours:minutes (or less than one minute); day details show seconds. The calendar starts on Monday and includes all dates of the settlement period, even across calendar months. Dates are keyboard accessible; press `Esc` to close details. Open **Calculation details and assumptions** to inspect contract hours, statutory frame and leave credit. If recalculation fails, the previous forecast stays visible with an error; **Reset to recorded pace** restores the default calculation.

Today’s ongoing work is included through server time; an ongoing break adds no work after its start. Temporary clock-outs are never saved. A missing clock-out from an earlier day or inconsistent sequence stops the forecast instead of inventing work. Missing scheduled-day records mark it provisional. Full-day annual leave, full-day absences and statutory holidays cannot receive work plans; the remaining work on half-day annual leave can be entered.

Statutory-holiday work and annual-leave credit are excluded from projected statutory overtime. Holiday work and Article 36 compliance require separate review; a zero forecast does not certify compliance. See MHLW’s [Flexitime explanation and implementation guide (Japanese PDF)](https://www.mhlw.go.jp/content/001140964.pdf), especially pages 9–10 and 13, for settlement, contract hours and annual-leave principles. Screens and implementation verified December 5, 2026.

## Forecast overview for administrators and HR

Administrators and HR open **Attendance → All-employee forecasts** to review all employees for the selected payroll month. Advisors with tenant-wide attendance access can also view it. Employees see only their personal view and cannot call the overview-summary API.

![All-employee forecast overview showing actual work, projected overtime and shortfall, and explicit unsupported or incomplete statuses](/screenshots/en/forecast-overview.png)

1. Select **Forecast list payroll month**. Each row shows employee code/name, workplace, actual work, projected overtime/shortfall, status and calculation time.
2. Use **Sort forecast list** for most/least overtime, largest/smallest shortfall, employee code or employee name. Unknown numeric values sort after calculated values in both directions.
3. Choose **Open calendar** on a calculated or provisional row to open that employee, workplace and the month selected in the overview. Use **Back to forecast list** to return.
4. Use **Refresh list** to fetch everyone again. Late responses from previous company/month selections are discarded. On mobile, scroll the table horizontally.

The overview uses default forecasts based on recorded pace; it does not include personal work-plan simulations. Rows have their own calculation timestamps and are not a simultaneous confirmed snapshot. **Calculated** means that a calculation was possible. **Provisional (missing records)**, **Unsupported (fixed hours or another system)**, **Setup incomplete**, **Review required**, **Not employed in this period**, **Settlement period not started** and **Failed to load** are distinct. Unsupported, unknown and failed calculations show `—`, separately from an actual calculated `0:00:00`.

These forecasts currently cover the [supported one-month flex profile](#one-month-flex-overtime-forecast). Employees on fixed hours and other systems remain listed, but do not receive this flex-specific prediction.

| Warning | Action |
| --- | --- |
| Missing clock-out/end-break or invalid sequence | Inspect originals and request a correction; do not invent times. |
| Missing scheduled-day record | Establish whether it was work, annual leave or another absence. |
| Insufficient breaks | Confirm actual breaks. Time that was worked cannot become a fictional break. |
| Work overlaps full-day leave/absence | HR must verify both facts. |
| Work requires month-boundary attribution | Outside current automated closing; reconcile through formal attendance administration. |

See [Hours, breaks and holidays](../legal/working-time.md) for primary sources.
