---
title: Permissions, invitations and audit
description: Standard roles, user/employee links, invitation links, access suspension and audit history.
---
# Permissions, invitations and audit

Login users and employees are distinct. Self-service punching needs an employee link. External viewers can be invited without one.

| Role | Main operations |
| --- | --- |
| Administrator | Company settings, employees/attendance/HR, approvals/closing, invitations, user roles/suspension and audit. |
| HR operator | Settings, registers, attendance, HR, approvals and closing; distinct from administrator elevation/user administration. |
| External adviser | Permitted attendance/basic-register viewing, without approval, closing or personal-information administration. |
| Employee | Own punches, attendance, requests, leave and notice acknowledgement. |

The standard UI uses these roles. Arbitrary department-manager routing and every possible granular permission screen are not provided.

## Invitations and employee links

Enter the email, role and employee in invitations. The recipient joins through a dedicated link. If email is unconfigured or fails, pass the issued link directly. It is an access credential and must not be published.

An administrator's initial employee link can be created in user permissions. One employee cannot be linked to multiple users. Replacing/removing an existing self-link or changing one's own privileges requires another administrator's involvement.

## Suspension and role changes

Administrators can suspend/resume company access and change roles/links. Suspended access is rejected from the next request. This does not delete a shared user account belonging to other companies. Changes that remove the last administrator or allow self-modification of privileges are restricted. Retention of former employees' records and suspension of login are separate tasks.

## Audit history

Audit history shows actors, timestamps, targets, actions and reasons. Events append in the same unit of work as business changes; ordering/hash chains are sealed and verified. Pending sealing events remain visible.

Audit helps detect modification but is not an externally stored signed certificate. Protect the database, administrator access and backups. See [Operational alerts](../operations/configuration.md) and [Record retention](./records.md).
