---
title: Language settings
description: Switch Japanese/English without changing attendance rules, entered data or exports.
---
# Language settings

Use **Language** on the sign-in/setup screen or at the top of the workspace to select Japanese or English. Selection updates the current screen, navigation, labels, warnings, errors and dates without reloading or clearing an unfinished form. The browser saves the choice for later visits and shares it with other tabs. If storage is unavailable, the choice still works for the current session.

Required-field, email-format and numeric-range validation messages also use the selected language. Editing a field or changing language clears stale validation text before the next validation. Native browser widgets such as date pickers may use the environment's own display conventions.

On first use, the first supported browser language is selected; unsupported preferences fall back to Japanese. A saved selection takes priority. This is a browser preference, not a company-wide setting.

Display language does not change Japan Standard Time, legal limits, calculations, ISO input dates, stored seconds, identifiers or employee/company names and reasons. User-entered content is not automatically translated. Existing statutory CSV exports, versioned payroll files, legal-document templates and transactional email retain their current Japanese format/content; check them before external delivery.

For this support site, use the language menu. Japanese pages keep their existing URLs; English pages use `/en/`. Page links/search follow the selected language. English legal explanations link to the same Japanese primary sources.

API integrations may send `Accept-Language: ja` or `en` for error titles/details. Continue using stable error codes and statuses for program logic.
