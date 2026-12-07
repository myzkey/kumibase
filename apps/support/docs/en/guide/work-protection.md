---
title: Individual work restrictions and maternity conditions
description: Record reviewed maternity, childcare and caregiving requests and manage maternity dates from the actual birth date.
---
# Individual work restrictions and maternity conditions

Open **Leave management → Employee → Individual work restrictions and maternity conditions**. Administrators and HR can save conditions; employees can read their own. Individual evidence references are not exposed to outside advisors through this form.

![Individual work restrictions and maternity form with synthetic example data](/screenshots/en/work-protection.png)

Individual conditions are encrypted using `KUMIBASE_PERSONNEL_KEY`. Operators must manage the key and its backup. Saving is unavailable without the configured key.

## Request-based restrictions

1. Enter references to reviewed requests, eligibility and company rules. Do not enter diagnoses or medical document text.
2. Add a restriction and choose its type, basis, start/end dates, actual request date and evidence references.
3. Childcare restrictions also require the child's birth date. The 24-hour monthly/150-hour annual limit requires the annual calculation origin.
4. Save the conditions. Version checks prevent concurrent overwrites; previous versions remain available as evidence.

| Basis | Restrictions |
| --- | --- |
| Maternity | No statutory overtime, statutory-holiday work, night work or work during a prohibited period |
| Childcare/caregiving | Exemption from prescribed overtime, night-work restriction, 24-hour/month and 150-hour/year overtime limits |
| Company | Additional reviewed company protections |

The app does not infer eligibility, family status, exclusions or effects on normal business operations from a category name. Record employer-reviewed conditions. Actual work is checked and punches are retained even when a restriction was breached. Violations or incomplete assessment evidence block automated closing. Flex restrictions covering only part of a settlement can require manual attribution review. Planned quantities have no start/end time and cannot authorize night work.

Monthly and annual caps use the request's origin. Missing historical work is not treated as a safe zero. Night work uses actual civil-date time between 22:00 and 05:00; statutory-holiday work uses the civil date on which the work occurred.

When a childcare/caregiving 24-hour/150-hour request year spans a workplace transfer, cross-workplace request-period attribution requires review and blocks automated closing.

## Birth dates and maternity leave

Select **Manage prenatal and postpartum leave dates**. Enter the expected birth date, requested prenatal start and multiple-pregnancy status. Prenatal eligibility includes the expected date within six weeks (fourteen for multiple births). The actual birth day is prenatal; the eight-week postpartum period starts the following day.

Once birth is confirmed, update the actual date. The linked absence is cancelled/replaced atomically, retaining history and using no annual-leave balance. Unconfirmed dates remain provisional; passing the due date requires confirmation. Reopen a closed month first if the changed coverage or contract treatment affects it.

An early return after six postpartum weeks requires an employee request, a medical confirmation date, and references to the medical assessment and permitted duties. Entering an arbitrary early date does not remove the work prohibition. Edit the linked maternity absence through this form.

## Absences across months and hourly leave

Nonannual absences support full-day or integer hours per scheduled day. Maternity absence is full-day. Employers must confirm hourly entitlements, remaining allowances and eligibility.

For flex, review contract treatment separately:

- **Keep** the agreed total.
- **Exclude** standard absence hours from the contract; exclusion of every scheduled day gives zero.
- **Credit** standard absence hours toward the contract, never toward actual statutory overtime.

Pay status does not select treatment. A reviewed multi-month absence applies to each month without duplicate monthly entry. An explicit monthly individual contract takes priority, preventing duplicate deductions. Hourly annual leave after a reduced schedule uses the applicable daily standard and retains historical conversions. Leave on suspended/nonworking days and overlapping hourly leave/absence exceeding the daily standard are rejected.

Monthly statutory overtime and full-settlement prescribed excess are assessed separately for multi-month flex. Exemption from prescribed overtime compares the settlement contract with actual work and used leave credit through the reported month; monthly 50-hour-average overtime is not automatically the prescribed-excess amount. Unconfirmed future conditions or period attribution require review.

## Primary sources

- [MHLW: prenatal and postpartum leave (Japanese)](https://www.bosei-navi.mhlw.go.jp/ninshin/sanzen_sango.html)
- [MHLW: maternity protection Q&A (Japanese)](https://www.bosei-navi.mhlw.go.jp/faq/faq05.html)
- [MHLW: childcare/caregiving law guide, including April/October 2025 changes (Japanese PDF)](https://www.mhlw.go.jp/content/11909000/000355354.pdf)
- [MHLW: childcare/caregiving overtime limits (Japanese)](https://www.mhlw.go.jp/seisakunitsuite/bunya/koyou_roudou/koyoukintou/ryouritsu/ikuji/overtimework/)
- [MHLW: hourly annual leave (Japanese PDF)](https://www.mhlw.go.jp/content/11200000/091214-1_04.pdf)

Benefits, social-insurance exemptions/filings, wage calculation and comprehensive legal eligibility decisions remain separate employer tasks.
