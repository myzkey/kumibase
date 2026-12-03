---
title: Language settings
description: Switch Japanese/English without changing attendance rules, entered data or exports.
---
# Language settings

> Screenshots use a fictional company and employee. Dates, balances and attendance are examples, not values to copy into your own records.

## Account screens

![My account with account information and the Language selector](/screenshots/en/account-language.png)

1. Open the account-name menu at the bottom of the sidebar.
2. Choose **My account**, then select Japanese or English under **Language**.
3. Confirm that headings and navigation change language, then choose **Back to previous screen** to resume work.

![Mobile My account screen with account information and display settings](/screenshots/en/account-mobile.png)

On mobile, open the account menu in the navigation above the content. Company names, employee names and entered reasons keep their original content.

## Preference storage and behaviour

After signing in, click your account name at the bottom of the sidebar, then choose **My account** → **Language** to select Japanese or English. On mobile, the account button appears above the navigation. My account opens on its own page (`/account`). Use **Back to previous screen** to return to your work. Unfinished input is retained while moving between My account and that screen in the same tab. Reloading the page does not retain unsaved input. On the sign-in/setup screen, use the **Language** selector shown on that screen.

Selection updates the current screen, navigation, labels, warnings, errors and dates. The browser saves the choice for later visits and shares it with other tabs. If storage is unavailable, the choice still works for the current session.

Required-field, email-format and numeric-range validation messages also use the selected language. Editing a field or changing language clears stale validation text before the next validation. Native browser widgets such as date pickers may use the environment's own display conventions.

On first use, the first supported browser language is selected; unsupported preferences fall back to Japanese. A saved selection takes priority. This is a browser preference, not a company-wide setting.

Display language does not change Japan Standard Time, legal limits, calculations, ISO input dates, stored seconds, identifiers or employee/company names and reasons. User-entered content is not automatically translated. Existing statutory CSV exports, versioned payroll files, legal-document templates and transactional email retain their current Japanese format/content; check them before external delivery.

For this support site, use the language menu. Japanese pages keep their existing URLs; English pages use `/en/`. Page links/search follow the selected language. English legal explanations link to the same Japanese primary sources.

API integrations may send `Accept-Language: ja` or `en` for error titles/details. Continue using stable error codes and statuses for program logic.
