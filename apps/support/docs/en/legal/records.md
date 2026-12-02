---
title: Registers, retention and employment notices
description: Statutory record sources, five-year text/three-year transition, retention origins and notice requirements.
---
# Registers, retention and employment notices

Reviewed December 1, 2026. See [Product operations](../guide/records.md).

| Record | Main legal basis | Product scope |
| --- | --- | --- |
| Employee register | Act Article 107; Regulations 53 | CSV from employee/personal records; rejects missing required fields. |
| Wage ledger | Act 108; Regulations 54 | Complete monetary/types/deductions ledger belongs to payroll; hours CSV is insufficient. |
| Working-time/important documents | Act 109; accurate-recording guidelines | Original punches, corrections/approvals, totals/findings retained; attendance CSV via API. |
| Annual-leave register | Regulations 24-7 and 56 | Confirm reference dates, timing/days and retain CSV. |

See the [Act](https://laws.e-gov.go.jp/law/322AC0000000049), [Regulations](https://www.mhlw.go.jp/web/t_doc?dataId=73023000&dataType=0) and [guidelines (PDF)](https://www.mhlw.go.jp/file/06-Seisakujouhou-11200000-Roudoukijunkyoku/0000149439.pdf). Limited exceptions by size/employee do not justify treating incomplete required records as complete.

## Retention periods and origins

The April 2020 amendment sets Article 109 retention at five years, with a three-year transitional period under supplementary Article 143 for the time being. See [MHLW retention Q&A](https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/syuugyoukisoku/q6.html), including possible continuing needs after the period.

**Kumibase uses a conservative five-year product policy.** This does not mean every document currently has one uniform five-year legal period or may be deleted after five years.

| Record/circumstance | Check |
| --- | --- |
| Employee register | Relevant termination/death origin. |
| Wages/important documents | Completion, final entry, payment due dates and document-specific origin. |
| Annual-leave register | End of the register's coverage period, rather than the leave entitlement's expiry alone. |
| Corrections/disputes/investigations | Reassess continuing needs and apply holds. |

Check Regulations Article 56 for origins. Inventories are operator declarations, not a complete audit of external documents/backups. Deadlines/hold releases do not trigger automatic deletion or real anonymisation.

## Employment-condition notices

Check Act Article 15 and Regulations Article 5. See [MHLW hiring-notice Q&A](https://www.check-roudou.mhlw.go.jp/qa/roudousya/koyou/q1.html). The [April 2024 changes](https://www.mhlw.go.jp/stf/newpage_32105.html) require checking applicability of workplace/duty change scope, renewal caps, indefinite-contract conversion opportunities and post-conversion terms.

Kumibase supplies preparation templates and delivery/receipt records, not certification of every contract/renewal's required particulars. Complete, verify and actually deliver the notice. Electronic delivery requires employee preference and conditions such as printable output. References, hashes and evidence of preference/format are retained; sending and electronic signatures are not performed.

## Company procedures for rules and agreements

For workplaces ordinarily employing ten or more, check work-rule preparation/filing under Articles 89/90 and communication under 106. Smaller workplaces still have notice obligations. Saving settings, recording notices and registering Article 36 agreements remain separate from legal conclusion, consultation, filing and communication.
