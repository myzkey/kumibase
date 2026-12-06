---
pageType: home
title: Kumibase Support
description: Understand attendance, approvals, closing, payroll handoff and Japanese legal sources.
hero:
  badge: In development 0.0.1 / For Japanese SMEs
  name: Kumibase
  text: Understand attendance and HR from the evidence.
  tagline: Setup, daily operations, corrections and primary legal sources for HR operators and employees.
  actions:
    - theme: brand
      text: Explore features
      link: /guide/features
    - theme: alt
      text: Start setup
      link: /guide/setup
features:
  - title: Keep records and decisions traceable
    details: Retain original punches, before/after corrections, independent approvals and reopening reasons.
  - title: Hand confirmed versions to payroll
    details: Reconcile closing sequences and CSV hashes, including time and absence differences after re-closing.
  - title: Separate law from product safeguards
    details: Follow MHLW/e-Gov primary sources and check legal applicability alongside supported scope.
---

## Find your task

| Task | Guide |
| --- | --- |
| Check whether your rules fit | [Scope and limitations](./guide/scope.md) |
| Prepare workplaces, employees and operators | [Initial setup](./guide/setup.md) |
| Record work or repair missing punches | [Punching](./guide/punch.md), [Corrections](./guide/requests.md) |
| Record annual leave or childcare/care absences | [Leave and absences](./guide/leave.md) |
| Close a month or correct past results | [Closing and payroll](./guide/closing-payroll.md) |
| Understand time/retention requirements | [Law and sources](./legal/index.md) |
| Run your own server | [Self-hosting](./operations/install.md) |
| Switch Japanese/English | [Language settings](./guide/language.md) |

## Follow the screens

Employees can start with [Punching and attendance](./guide/punch.md), then [Correction requests](./guide/requests.md). HR operators can follow [Initial setup](./guide/setup.md), [Leave management](./guide/leave.md) and [Closing and payroll](./guide/closing-payroll.md). The guides include Japanese/English screenshots and checks after each operation. [Language settings](./guide/language.md) also shows mobile screens. Screen examples were verified against the implementation on December 3, 2026.

:::info Current scope
Kumibase is in development. Initial operation covers ordinary industries, fixed hours, a forty-hour week, a fixed weekly calendar-day statutory holiday and hire-date-based annual leave. One-month flex settings, punches and forecasts are [restricted](./guide/punch.md#one-month-flex-overtime-forecast); automated closing and payroll CSV are excluded. Calculation libraries and complete operational workflows have different scope. Check [Eligibility and limitations](./guide/scope.md) before adoption.
:::

These guides reflect implementation and source review dated December 1, 2026. They do not certify individual employment facts or legal compliance. English explanations link to Japanese primary sources.
