---
title: Initial setup
description: Configure the company, workplace, rules, employee history and independent approvers before use.
---
# Initial setup

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

1. **Create the company and administrator.** Use the setup token at `/setup`, or accept an invitation. Login users and employees are separate records. A second operator may be needed for changes that cannot be self-approved.
2. **Create workplaces and departments.** Configure a fixed common or weekday-specific schedule. Planned breaks never replace actual break records.
3. **Set work rules and calendars.** Confirm the week start, payroll closing day, fixed statutory holiday, scheduled days and public holidays. The initial rule/calendar history must cover the required period, including employee hire dates. Unsupported boundary migrations require separate review.
4. **Confirm supported scope.** Record applicability and evidence for each workplace. Punching/closing stay disabled until confirmation is complete.
5. **Register employees and effective-date history.** Enter employee code/name/hire date; workplace, department, employment type/title; and attendance assignments, scheduled days/hours and annual scheduled days. Personal information uses the configured encryption key.
6. **Configure hourly annual leave where applicable.** Record the labour-management agreement reference, year origin, hours equivalent to one day and acquisition increment. Proportionate entitlement depends on scheduled hours/days, not merely the job label.
7. **Invite users and independent approvers.** Link employees for self-service. Provide enough distinct eligible approvers; a read-only adviser cannot substitute for an approver.

Node automatically generated setup tokens are private files, not log entries. Read `/data/setup-token` with `docker exec kumibase cat /data/setup-token`, or `docker compose -f apps/kumibase/compose.yaml exec app cat /data/setup-token`. An explicitly configured `KUMIBASE_SETUP_TOKEN` takes precedence. Workers uses its configured secret.

## Create the company

![Company setup form with the company name and administrator email](/screenshots/en/company-setup.png)

At `/setup`, enter your server’s setup token, company name and administrator email, then choose **Register company and continue**. Complete the administrator’s name and password on the invitation screen. The token is deliberately empty in this screenshot; keep tokens and invitation links out of shared images.

## Set up an employee

![Employee register showing the effective attendance assignment](/screenshots/en/employee-assignment.png)

Open **Employee register**, register a person and select them from the list. Save **Employment terms**, then **Attendance assignment**, using the correct effective dates. Check the saved history below the form. The example’s date input has advanced to the next future version after saving; the effective date already saved appears in the history. Creating an employee record alone does not enable punching. Invite a linked employee account after these steps are complete.

Before production use, verify punches and actual breaks, monthly totals, independently approved corrections, cross-week calculations, leave grants/balances and backup restoration. See [Scope](./scope.md), [Settings](./settings.md) and [Permissions](./permissions.md).

For one-to-three-month flex, use the [dedicated settings and forecast flow](./punch.md#flex-overtime-forecast) rather than registering it as fixed hours.
