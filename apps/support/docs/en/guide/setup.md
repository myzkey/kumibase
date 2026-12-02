---
title: Initial setup
description: Configure the company, workplace, rules, employee history and independent approvers before use.
---
# Initial setup

1. **Create the company and administrator.** Use the setup token at `/setup`, or accept an invitation. Login users and employees are separate records. A second operator may be needed for changes that cannot be self-approved.
2. **Create workplaces and departments.** Configure a fixed common or weekday-specific schedule. Planned breaks never replace actual break records.
3. **Set work rules and calendars.** Confirm the week start, payroll closing day, fixed statutory holiday, scheduled days and public holidays. The initial rule/calendar history must cover the required period, including employee hire dates. Unsupported boundary migrations require separate review.
4. **Confirm supported scope.** Record applicability and evidence for each workplace. Punching/closing stay disabled until confirmation is complete.
5. **Register employees and effective-date history.** Enter employee code/name/hire date; workplace, department, employment type/title; and attendance assignments, scheduled days/hours and annual scheduled days. Personal information uses the configured encryption key.
6. **Configure hourly annual leave where applicable.** Record the labour-management agreement reference, year origin, hours equivalent to one day and acquisition increment. Proportionate entitlement depends on scheduled hours/days, not merely the job label.
7. **Invite users and independent approvers.** Link employees for self-service. Provide enough distinct eligible approvers; a read-only adviser cannot substitute for an approver.

Before production use, verify punches and actual breaks, monthly totals, independently approved corrections, cross-week calculations, leave grants/balances and backup restoration. See [Scope](./scope.md), [Settings](./settings.md) and [Permissions](./permissions.md).
