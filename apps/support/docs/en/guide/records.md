---
title: Registers and HR documents
description: Export registers, prepare employment notices and record delivery, retention inventories and holds.
---
# Registers and HR documents

## CSV registers

In leave management choose the employee, reference date and register.

| Register | Availability | Checks |
| --- | --- | --- |
| Annual paid leave | UI/API CSV | Reconcile grants, usage and reference dates with actual operation. |
| Employee register | HR/admin UI/API CSV | Required personal, employment, duties/history and termination/death fields must be complete. |
| Attendance | API CSV | Distinguish closed/provisional records and inspect daily time/findings. |
| Wage ledger | Complete ledger not provided | Payroll must include amounts, wage types, deductions and payment details. |

The payroll hours CSV is not a complete wage ledger. Confirm that records can be retained, printed and submitted. Dedicated statutory PDF forms and electronic submissions to the labour standards office are not provided.

## Employment notices

In HR documents/retention:

1. Select the employee and fixed-term/part-time conditions to show a preparation template.
2. Complete contract period, workplace/duties and change scope, work/break times, holidays, wages and termination, and reconcile the contract/rules.
3. Deliver through the company's formal process. Showing a template is not delivery.
4. Record the delivered file, storage/document reference, delivery date and method.
5. Record employee acknowledgement or a separate operator declaration of paper receipt.

File hashing occurs on the device. Only the reference/hash is saved on the server; the company must retain the actual document. Electronic delivery needs evidence of the employee's request and a printable format. Kumibase does not send the file, execute an electronic signature or obtain consent itself. Employee acknowledgement and an operator's receipt declaration remain distinct.

## Retention inventories and holds

Record the final dates of attendance, request/approval and annual-leave records, related payment due dates and inventory evidence. Employee-register origins use termination information; annual-leave registers require the end of the register's coverage period.

The default product policy is a conservative five years. [Legal retention guidance](../legal/records.md) distinguishes statutory text, transitional rules, origins and product policy.

For disputes/investigations, record a hold with reasons/evidence. Release also retains a reason/reference and history. Inventories are operator declarations. A displayed elapsed deadline or released hold does not authorize automatic deletion/anonymisation; those destructive business functions are not provided. Prepare [backups and restoration](../operations/backup.md) separately.
