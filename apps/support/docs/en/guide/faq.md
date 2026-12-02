---
title: FAQ
description: Common issues with punches, approvals, leave, closing, payroll and retention.
---
# FAQ

## Why can I not punch?

Check employee linking, employment dates, terms/assignments from hire, rules, schedules and calendars. Unconfirmed/revoked workplace scope also blocks punching. Follow [Initial setup](./setup.md).

## Did my save succeed?

Use the previous-punch retry/verification action. Distinguish retrying the same operation from creating a new punch. Requests also identify repeated identical submissions; inspect history before recreating with different content.

## Why can the employee not approve a proxy request?

The subject employee cannot approve their own attendance, even with another requester. Provide enough different eligible approvers excluding requester and subject.

## Why is my planned break not deducted?

A plan is not an actual break. Record actual breaks through punches/corrections. Worked time remains and insufficient breaks are flagged. See [Legal basis](../legal/working-time.md).

## Why is annual leave rejected despite a balance?

Check employment/schedule on the date, overlaps, closed periods and future allocation. Hourly leave also needs agreement/conversion/origin history. Actual and reserved balances may refer to different dates.

## Why is closing blocked?

Check pending approvals, missing punches/records, overlaps, applicable Article 36 agreements, history, previous-employer evidence and unsupported attribution. Reasons cannot override incomplete records or unsupported systems. See [Closing](./closing-payroll.md).

## What does an incomplete Article 36 evaluation mean?

Required agreement/history/employment evidence or period alignment is missing. It does not mean within limits. Even a completed evaluation requires reading its findings. On-screen forecasting and email notifications are separate features.

## Are other absences paid?

Entitlement, pay status and annual-leave attendance treatment differ. HR verifies rules and records them. An absence record does not determine allowances or benefits.

## Can all payroll CSV time columns be added together?

No. Night and other attributes overlap overtime/holidays. Reconcile seconds, premium categories, rounding, absence JSON and calendars in payroll. Complete wage ledgers and monetary payroll calculations remain external.

## Are records deleted after the retention deadline?

No automatic deletion occurs. Inventories, deadlines and holds do not issue permission for deletion/anonymisation. Recheck legal origins, payment, corrections, disputes and external evidence.

## Are flexitime, variable hours or holiday transfers supported?

They are outside the initial operational scope. A library/type does not imply a complete UI workflow. See [Scope](./scope.md).

## Why did an invitation/reset email not arrive?

Pass an issued invitation link directly if necessary. Password reset requires email configuration and explicitly errors when unavailable. See [Email gateway](../operations/configuration.md).
