---
title: Corrections and approvals
description: Add, amend or void punches with independent approvals and retained history.
---
# Corrections and approvals

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

Requests link originals, decisions and resulting corrections without overwriting the original punch. They do not automatically turn incomplete records into normal attendance.

## Submit a request

1. Open requests/approvals and select the date.
2. Choose a punch correction: add a missing punch, change a timestamp or void a punch.
3. Enter the correct time/type, reason and required approval count. Input times are JST.
4. Submit and distinguish the pending request from the original records until approved.

The standard form targets one punch per request. A proxy request retains its requester and reason. Annual leave is also requested from this screen.

![Punch correction form with work date, punch type, correct timestamp, reason and approval count](/screenshots/en/correction-request.png)

This example adds a missing clock-in. Selecting the missing-punch option adds a record; selecting an existing punch targets that record for correction. Choose **Submit request**, confirm the success message and check **Request history** for the pending status. Enter the actual verified time, not the example’s 09:00.

## Review a request

Approvers inspect company-wide pending requests, before/after records, reasons and previous decisions. One to five stages are supported, with a different person at each stage.

- Neither the requester nor the subject employee can approve, even when somebody else submitted on their behalf.
- Submission is refused if too few distinct eligible approvers exist.
- Decisions against stale versions and competing decisions on the same version are rejected.
- Final approval and record application occur in the same unit of work.
- Future timestamps, additions outside employment, closed periods, insufficient balances and overlapping leave are checked again when applying.

The approval count is a product rule, not a statutory requirement for a universal number of approvers. Pending approval does not erase time actually worked.

![Another administrator’s pending request showing before/after records, decision and comment](/screenshots/en/request-approval.png)

In requests/approvals, inspect the pending request, compare the before/after values and verify the reason. Select approve or reject, add a comment where needed and choose **Record decision**. Check decision history and, after final approval, inspect the affected attendance date.

## History and withdrawal

Employees can inspect their requests and withdraw pending ones. HR/admin users can switch between company-wide pending requests and an employee's full history. Original/corrected times, decision makers, dates and comments remain available. Correct an erroneous approved request through a new correction rather than deleting its history.

For closed records, [reopen with a reason](./closing-payroll.md), including affected later periods where required, then correct, approve, close again and reconcile payroll differences.

See the [MHLW guidelines on accurate recording of working hours (Japanese PDF)](https://www.mhlw.go.jp/file/06-Seisakujouhou-11200000-Roudoukijunkyoku/0000149439.pdf).
