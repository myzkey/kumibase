---
title: Closing and payroll handoff
description: Review attendance, close/reopen periods, export versioned CSV and reconcile payroll receipts.
---
# Closing and payroll handoff

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

Administrators/HR select a workplace and payroll month in closing/exports. Closing fixes a version of the records; it does not make unlawful work lawful.

![Closing and exports screen with workplace, payroll month and period review](/screenshots/en/monthly-closing.png)

1. Open **Closing & exports**.
2. Select the workplace and payroll month. This screenshot shows an unclosed period, not a successful close.
3. Complete the checks below and close only a period that has ended.
4. Confirm the closed status and sequence number before selecting that version in the payroll CSV section further down the screen.


Reviewed flex records support closing and payroll CSV. Intermediate months settle monthly overtime; shortage and within-statutory excess settle at the end. Flex does not apply a daily Article 36 extension limit; employee coverage, monthly/annual limits and holiday-work conditions remain checked. See [MHLW’s guide, page 13 (Japanese PDF)](https://www.mhlw.go.jp/content/11200000/001138969.pdf). Individual restrictions and incomplete attribution cannot be cleared by a review reason.
## Before closing

1. Resolve missing clock-outs, end-breaks and scheduled-day records.
2. Complete corrections and leave approvals.
3. Resolve work overlapping full-day annual leave/absences.
4. Confirm the filed Article 36 agreement and historical results. In settings or closing, save daily ordinary/special limits, covered employees and statutory-holiday permission, days, daily hours and allowed windows. A month with overtime/holiday work cannot close without these conditions.
5. Check payroll/agreement origins and recent hires' previous-employer evidence. Compare actual work against saved conditions. A special daily limit also needs activation evidence; a reference to a document alone does not replace the settings.
6. Run review/close. An unfinished payroll period cannot close.

Concurrent input changes and competing closes are detected. The result, input snapshot, rule versions and hashes are retained. The agreement-condition version, original reference and reason are included. One common condition set is supported per agreement, not multiple occupation-specific sets. Settings do not alter statutory caps or certify authenticity/filing.

Daily overtime follows its working-day attribution. Holiday work follows actual intervals on each calendar day. Split overnight allowed windows, for example `00:00–05:00` and `22:00–24:00`. Unconfirmed month-crossing attribution blocks closing instead of truncating work to pass.

## Record actual problems

An independent reviewer can record facts, response and reasons to preserve actual results with insufficient breaks or already incurred excesses. Warnings remain in snapshots and payroll output.

Reasons cannot override missing punches/history, pending approvals, unsupported systems or unconfirmed legal attribution. Special-clause evidence separately records temporary circumstances, procedure time/content/counterparty and health/welfare measures. Missing evidence or retrospective procedures are not converted into normal activation.

Special daily values require activation evidence for that employee/month. Daily activation alone does not increase the count of months exceeding 45 overtime hours. Monthly limits/counts and annual limits remain separate checks.

## Export payroll CSV

Choose the closing sequence/version, including an older version after re-closing.

| Item | Meaning |
| --- | --- |
| Format | New snapshots use `kumibase.seconds.v3`; legacy snapshots retain their recorded v1/v2. |
| Unit | Integer seconds; reconcile rounding and conversion in payroll. |
| Categories | Actual, statutory/scheduled regular, non-scheduled within statutory limits, overtime, over-60-hour overtime, night, statutory holiday and annual leave. |
| Findings | Warnings present at closing remain. |
| Flex settlement | v3 adds settlement-complete status, shortage seconds, within-statutory excess and overtime originating in earlier months. |
| Other absences | v2/v3 JSON includes type, period, day/hour unit, pay status and attendance-rate treatment. |
| Reconciliation | Closing sequence and file SHA-256 hash. |

Night and other attributes overlap. Do not sum every column to obtain hours or pay. Absence JSON does not itself determine payable days/amounts: reconcile calendars/rules externally. Supply absence details separately for legacy v1. The same version is regenerated from its snapshot even if names later change. A filename's `v1` can denote a closing sequence rather than the internal CSV format version.

## Record payroll receipt and corrections

Export the selected version, then record destination, import evidence/reference and receipt time. This is an operator declaration tied to the snapshot/hash, not an automatic acknowledgement from payroll software.

For an error after closing:

1. Reopen with a reason and reopen affected later periods as directed.
2. Submit attendance corrections for independent approval. Before changing agreement conditions, reopen affected closed periods, then save a new version with original reference/reason; history remains.
3. Recalculate, review and close again.
4. Compare old/new time, employee name/code, findings and absence categories.
5. Correct/reimport payroll and update the receipt declaration.

Old receipts remain and require reconciliation after reopening/re-closing. The next 24 months of affected closings are conservatively guarded; this is not an automatic recalculation of every possible downstream effect. See [Registers](./records.md) and [Article 36](../legal/overtime.md).


## Transfers and combined limits

Separate workplace flex settlements do not replace the employee-wide cap: overtime plus statutory-holiday work must stay below 100 hours in a month and within an 80-hour average over two to six months across the same company’s workplaces. Workplace agreement limits, including 45/360 hours and the special annual 720-hour limit, remain workplace-specific. See [MHLW, December 28, 2018 interpretation, Q7 (Japanese)](https://www.mhlw.go.jp/web/t_doc?dataId=00tc3842&dataType=1&pageNo=1). A month without employment at the destination contributes zero only for that workplace; the combined check includes the actual source workplace. Missing required history blocks closing.
