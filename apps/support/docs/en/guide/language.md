---
title: Language settings
description: Switch Japanese/English without changing attendance rules, entered data or exports.
---
# Language settings

After signing in, click your account name at the bottom of the sidebar, then choose **My account** → **Language** to select Japanese or English. On mobile, the account button appears above the navigation. My account opens on its own page (`/account`). Use **Back to previous screen** to return to your work. Unfinished input is retained while moving between My account and that screen in the same tab. Reloading the page does not retain unsaved input. On the sign-in/setup screen, use the **Language** selector shown on that screen.

Selection updates the current screen, navigation, labels, warnings, errors and dates. The browser saves the choice for later visits and shares it with other tabs. If storage is unavailable, the choice still works for the current session.

Required-field, email-format and numeric-range validation messages also use the selected language. Editing a field or changing language clears stale validation text before the next validation. Native browser widgets such as date pickers may use the environment's own display conventions.

On first use, the first supported browser language is selected; unsupported preferences fall back to Japanese. A saved selection takes priority. This is a browser preference, not a company-wide setting.

Display language does not change Japan Standard Time, legal limits, calculations, ISO input dates, stored seconds, identifiers or employee/company names and reasons. User-entered content is not automatically translated. Existing statutory CSV exports, versioned payroll files, legal-document templates and transactional email retain their current Japanese format/content; check them before external delivery.

For this support site, use the language menu. Japanese pages keep their existing URLs; English pages use `/en/`. Page links/search follow the selected language. English legal explanations link to the same Japanese primary sources.

API integrations may send `Accept-Language: ja` or `en` for error titles/details. Continue using stable error codes and statuses for program logic.
