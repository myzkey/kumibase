---
title: Article 36 agreements and overtime limits
description: Ordinary/special limits, daily and holiday company conditions, activation evidence and incomplete evaluation.
---
# Article 36 agreements and overtime limits

Reviewed December 2, 2026. This covers ordinary industries, not special rules for doctors/drivers and similar categories.

## Agreement and filing

Statutory overtime/holiday work requires an Article 36 agreement, filing and applicable procedures. Registration in Kumibase does not conclude/file the agreement, elect worker representatives or communicate its terms. See the [MHLW circulars and guidance](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000148322_00001.html). Ordinary caps took effect in April 2019, and April 2020 for SMEs, separately from special-sector transitional arrangements.

| Check | Ordinary statutory limit | Statutory-holiday work |
| --- | --- | --- |
| Ordinary overtime | 45 h/month, 360 h/year | Excluded. |
| Special-clause annual overtime | At most 720 h/year | Excluded. |
| Single month | Overtime + statutory-holiday work strictly below 100 h | Included; exactly 100 h fails. |
| Every two–six-month average | Overtime + statutory-holiday work at most 80 h | Included. |
| Months exceeding 45 overtime hours | At most six/year | Count ordinary overtime. |

Special clauses require temporary special circumstances and other conditions; 720 hours is not blanket permission. Check lower company-agreement caps too. Annual variable-hour limits such as 42/320 have different conditions and are outside initial scope. See [Article 36](https://www.mhlw.go.jp/web/t_doc?dataId=73022000&dataType=0).

## Register and evaluate company conditions

In settings/closing, register workplace, origin, filing date, monthly/annual agreed caps and any special clause. Then save ordinary/special daily overtime limits, covered employees, holiday permission, maximum days/month, hours/day and allowed calendar-day windows. Future filing dates, overlapping periods and invalid values are rejected. Company settings cannot raise statutory limits.

Agreements specify daily/monthly/annual extensions and holiday conditions. Transcribe the original using [MHLW proper agreement guidance (PDF)](https://www.mhlw.go.jp/content/001202904.pdf) and [overtime-limit guidance](https://www.startup-roudou.mhlw.go.jp/36_pact.html). Operators verify authenticity, duties/coverage, labour-management procedures and filing.

Attendance screens show actual results, an 80% approach warning and a month-to-date pace projection. The 80% threshold is a product setting, not a statutory cap.

- **Incomplete:** agreement conditions, history, other-employer evidence, period coverage or special daily activation evidence is missing. This does not mean within limits. Separately inspect any established excess findings.
- **Evaluated:** read findings too. Numerical comparison is not certification of procedural legality.
- Forecasts are UI/API queries; automatic Article 36 email/push notifications are not provided.

The app checks coverage, daily caps, unauthorised holiday work and holiday days/hours/windows. Overlapping actual holiday intervals are merged; even one second counts as one holiday-work day. A month with overtime/holiday work cannot close without conditions; a document reference cannot bypass configuration/comparison.

Daily overtime follows working-day attribution. Holiday intervals are split by actual calendar day. Unconfirmed month-crossing attribution/quantities stay incomplete and block closing, rather than being conveniently truncated or estimated.

Condition history retains originals/reasons and closing stores the used snapshot. Changes affecting closed periods require reopening. Only one common set per agreement is supported, without automatic occupation/department-specific selection. See [Settings](../guide/settings.md).

## Periods and history

Payroll months, agreement months/years and rolling two–six-month windows differ. Renewal does not discard required preceding months. Missing records are neither zero nor proof that limits did not apply.

Automated closing currently requires matching payroll/agreement month origins; mismatches are rejected/incomplete rather than substituting payroll totals. [Revised Act Q&A question 2-32 (PDF)](https://www.mhlw.go.jp/content/000487097.pdf) addresses previous/concurrent employment. Recent hires may need evidence of no other-employer hours. Full aggregation where other hours exist is outside initial scope.

## Special activation and already incurred excesses

For each employee/month, record temporary circumstances, activation evidence, procedure date/content/counterparty and health/welfare measures. Numerical caps and activation procedures are separate.

Using a special daily value also requires evidence. Ordinary queries do not assume activation: an ordinary daily excess remains unconfirmed/incomplete, and exceeding the special value remains an excess. A daily activation record alone does not count as a statutory month over 45 hours; monthly results and the ordinary agreed monthly limit are evaluated separately.

Unclear chronology, retrospective procedures or missing evidence do not become normal activation. A reasoned close preserves violations/findings. Operators and qualified specialists verify authenticity and validity of the agreement's procedures.
