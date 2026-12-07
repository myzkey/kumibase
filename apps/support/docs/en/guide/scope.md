---
title: Scope and limitations
description: Supported Japanese attendance rules, blocked cases and responsibilities that remain outside the product.
---
# Scope and limitations

A mismatch in scheduled time bands that prevents reliable time classification blocks automated closing. Calculations crossing the April 1, 2023 SME overtime-premium change also stop when the required historical attribution/cumulative evidence is unconfirmed.

The initial product is intended for roughly 5–50 employees. This is a product target, not a statutory boundary.

## Supported initial operation

- Japan, Japan Standard Time (JST).
- Fixed schedules, including fixed weekday-specific schedules, and reviewed one-to-three-month flex; ordinary statutory limits with the applicable flex settlement rules.
- A fixed calendar-based weekly statutory holiday.
- Hire-date-based ordinary or proportionate statutory annual-leave grants.
- Ordinary industries and employees without aggregation of hours from other employers.

An administrator must confirm the workplace's scope and supporting evidence. Unconfirmed or revoked confirmation disables punching and closing.

## Outside the initial automated operation

monthly/yearly/weekly variable working hours; the 44-hour exception; four holidays over four weeks; continuous 24-hour work; statutory-holiday transfer workflows; managerial exemptions, discretionary/deemed hours and highly skilled professional exemptions; special rules for doctors, drivers, construction, agriculture and similar sectors; unimplemented special protections for minors and other unsupported conditions; concurrent/previous-employer hour aggregation; and common-date, advance or split annual-leave grants.

Reviewed one-to-three-month flex supports settings, punches, full-cycle forecasts, closing and payroll CSV within the [documented restrictions](./punch.md#flex-overtime-forecast). Register maternity, childcare and caregiving conditions under [individual work restrictions](./work-protection.md). Violations or unresolved attribution block closing. Variable-hour systems remain outside operational support.

| Case | Product response |
| --- | --- |
| Missing punches or pending requests | Closing is blocked. |
| Insufficient actual breaks or an already incurred excess | Facts, response and an independent review are required; no fictional break is deducted. |
| Work crossing a payroll month or an unconfirmed following start | Automated closing stops where attribution is unsupported. |
| Different payroll/Article 36 origins or missing historical coverage | Required evidence is checked; incomplete results are not a finding of safety. |
| Mid-month workplace transfer | Future transfers between reviewed flex workplaces with the same payroll and week origins settle separately. Fixed schedules, returning to the same workplace within one month, and different origins block closing. |
| Unknown historical agreement conversion/unit | Not guessed as zero or one hour; confirm originals and migrate under controlled procedures. |

Entering a reason does not make an unlawful situation lawful. Company settings cannot raise statutory limits.

## Responsibilities outside the app

The employer must confirm legal applicability, agreement authenticity/filing, work rules and notice delivery, actual working facts, complete statutory records, payroll calculation/import, and suitable retention/backup. Real email delivery, payroll integration and restoration of your deployed D1 environment require operational verification. This documentation is not a certification that every company configuration complies with law.
