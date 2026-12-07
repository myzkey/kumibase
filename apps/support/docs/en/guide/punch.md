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

## Flex overtime forecast

In **Settings → Work system type → Flex time**, enter contract hours, standard daily hours and references to the agreement and work rules. Confirm eligibility, employee control of start/end times, and no shortage carry-over. Assign the system from the first day of a payroll period. Switching an employee already assigned to fixed hours to another system kind is not currently supported.

JST flex with a statutory 40-hour calendar frame supports one to three settlement months. Shared contract totals must exceed zero and stay within 160 hours × months; daily standards use whole minutes. These are product restrictions. Multi-month agreements require an anchor on the first payroll day and an actual agreement filing date. Enter the contract total for the entire settlement. Each month’s 50-hour weekly-average excess is retained; final 40-hour settlement excess excludes overtime already counted. The calendar covers the whole settlement. The scheduled-days exception, shortage carry-over and automated core-time checks remain outside scope. Reviewed actual records support closing and payroll CSV.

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

Statutory-holiday work and annual-leave credit are excluded from projected statutory overtime. Holiday work and Article 36 compliance require separate review; a zero forecast does not certify compliance. See MHLW’s [Flexitime explanation and implementation guide (Japanese PDF)](https://www.mhlw.go.jp/content/001140964.pdf), especially pages 9–10 and 13, for settlement, contract hours and annual-leave principles. Screens and implementation verified December 7, 2026.

## Forecast overview for administrators and HR

Administrators and HR open **Attendance → All-employee forecasts** to review all employees for the selected payroll month. Advisors with tenant-wide attendance access can also view it. Employees see only their personal view and cannot call the overview-summary API.

![All-employee forecast overview showing actual work, projected overtime and shortfall, and explicit unsupported or incomplete statuses](/screenshots/en/forecast-overview.png)

1. Select **Forecast list payroll month**. Each row shows employee code/name, workplace, actual work, projected overtime/shortfall, status and calculation time.
2. Use **Sort forecast list** for most/least overtime, largest/smallest shortfall, employee code or employee name. Unknown numeric values sort after calculated values in both directions.
3. Choose **Open calendar** on a calculated or provisional row to open that employee, workplace and the month selected in the overview. Use **Back to forecast list** to return.
4. Use **Refresh list** to fetch everyone again. Late responses from previous company/month selections are discarded. On mobile, scroll the table horizontally.

The overview uses default forecasts based on recorded pace; it does not include personal work-plan simulations. Rows have their own calculation timestamps and are not a simultaneous confirmed snapshot. **Calculated** means that a calculation was possible. **Provisional (missing records)**, **Unsupported (fixed hours or another system)**, **Setup incomplete**, **Review required**, **Not employed in this period**, **Settlement period not started** and **Failed to load** are distinct. Unsupported, unknown and failed calculations show `—`, separately from an actual calculated `0:00:00`.

These forecasts cover the [supported one-to-three-month flex profile](#flex-overtime-forecast). Fixed-hour employees remain listed without flex projections. Workplace transfers aggregate separate forecasts without offsetting shortages against overtime, with a calendar link for each workplace.

| Warning | Action |
| --- | --- |
| Missing clock-out/end-break or invalid sequence | Inspect originals and request a correction; do not invent times. |
| Missing scheduled-day record | Establish whether it was work, annual leave or another absence. |
| Insufficient breaks | Confirm actual breaks. Time that was worked cannot become a fictional break. |
| Work overlaps full-day leave/absence | HR must verify both facts. |
| Work requires month-boundary attribution | Outside current automated closing; reconcile through formal attendance administration. |

See [Hours, breaks and holidays](../legal/working-time.md) for primary sources.

## Reduced hours, leave of absence and return to work

![Individual flex conditions with ordinary work, suspension and return at reduced hours](/screenshots/en/flex-conditions.png)

Administrators and HR staff can open **Individual flex working conditions** under **Attendance**, after choosing an employee, workplace and payroll month. Each record applies only to that settlement period. If reduced hours continue, record the agreed total for each subsequent period.

1. Enter the **Agreed contract total for the settlement period (hours)**. This is the agreed total for the entire period, not a daily rate. Zero is allowed for a fully suspended period. The 160-hour maximum remains a product limit.
2. Enter the names, versions and locations of the work rules, labor-management agreement and individual agreement in **Working conditions reference**. Avoid unnecessary sensitive information such as diagnoses.
3. Use **Add working conditions segment** to cover the full period without gaps or overlaps. Set each segment's standard daily minutes (for example, 480 for ordinary hours or 360 for reduced hours). Mark suspension segments as leave of absence. End suspension the day before return and start the ordinary or reduced-hours segment on the return date.
4. **Save working conditions** updates the basis used by employee calendars, administrator summaries, API and MCP. Employees can read their own conditions but cannot edit them. Restoring the shared system also appends a version. Concurrent updates and changes to closed periods are rejected.

For example, April 1–14 can use an eight-hour standard, April 15–20 can be suspended, and April 21–30 can use six hours following return. The contract total is explicitly agreed and reviewed; the system does not infer it from segment dates or absence days. Record paid/unpaid absence and attendance-rate treatment separately under **Leave**. These conditions alone do not change annual leave balances, absence allowances, payroll or benefit entitlement.

Observed work pace is normalised by each day's standard hours before projecting reduced-hours days. Suspension is excluded from pace, plans and missing-punch warnings. Full- and half-day annual leave credits use the standard hours effective on the leave date. Conflicting work or annual leave during suspension stops the forecast. Absence records without a reviewed individual contract total also require review.

**Reduced hours or suspension do not automatically reduce the statutory frame.** Contract excess/shortage and statutory overtime remain separate. See the [MHLW flex guide](https://www.mhlw.go.jp/content/001140964.pdf) and [MHLW reduced-hours employment benefit guidance](https://www.mhlw.go.jp/content/11600000/001395102.pdf). This configuration does not determine eligibility for a benefit. Hourly annual leave, hourly absence, mid-period changes between fixed and flex systems, joining/leaving mid-period and two- or three-month settlement remain outside the supported scope.


## Partial employment and workplace transfer

Shortened employment periods use a reviewed monthly contract or the explicitly selected company rule for calendar-day proration. The agreement anchor never moves with the hire date. Future transfers between reviewed flex workplaces sharing payroll and week boundaries settle each workplace separately. Returning to the same workplace within one payroll month, fixed-hour transfers and changing work-system kind are outside this automatic transfer workflow. Reduced daily standards, hourly annual leave/absence and multi-month absences are explained in [individual conditions](./work-protection.md). A reduced schedule or absence alone does not reduce the statutory frame. See MHLW’s [flex guide, pages 13 and 22 (Japanese PDF)](https://www.mhlw.go.jp/content/11200000/001138969.pdf).


![Flex calendar spanning a full three-month settlement](/screenshots/en/multi-month-flex.png)


For mid-period retirement, open **Employee register → Basic information → Register or correct retirement date** and record the date and evidence. Subsequent punches, booked annual leave and pending requests must be resolved without deleting actual facts. Reopen earlier months from the settlement start when multi-month contract proration changes them. This records an employment fact and does not certify the legal validity of a termination.
