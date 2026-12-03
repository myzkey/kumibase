---
title: Maintaining documentation
description: Bilingual Rspress pages, local builds, source updates and evidence ownership.
---
# Maintaining documentation

Sources are in `apps/support/docs/ja` and `apps/support/docs/en`; public assets are shared in `docs/public`. The default Japanese URLs stay unprefixed; English uses `/en/`. Rspress supplies the language switch, local search and mobile navigation.

`theme/index.tsx` shows the home body after feature cards; `styles.css` controls readability/colour. Normal page additions need no theme change.

## Develop and build

Run from the root:

```sh
pnpm docs:dev
pnpm docs:check
pnpm docs:build
pnpm --filter @kumibase/support preview
```

Read the server log for local URLs. Development listens on localhost. Static output is `apps/support/dist`; these commands do not publish/deploy it. To serve a subpath, build with e.g. `SUPPORT_BASE_PATH=/support/` and verify trailing slashes, static HTML, 404s and both languages.

## Publishing with GitHub Pages

`.github/workflows/support-pages.yaml` builds for `/<repository-name>/`, runs browser checks, then deploys to GitHub Pages. The public URLs are [Japanese](https://myzkey.github.io/kumibase/) and [English](https://myzkey.github.io/kumibase/en/).

For the initial setup, choose **Pages → Source → GitHub Actions** in the repository settings. Push relevant changes to `main` or use **Actions → Support Pages → Run workflow** to publish. Pull requests only run validation. For a custom domain, update the workflow's `SUPPORT_BASE_PATH` to match the hosting path.

```sh
SUPPORT_BASE_PATH=/kumibase/ pnpm docs:check
SUPPORT_BASE_PATH=/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
SUPPORT_URL=https://myzkey.github.io/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
```

Checks cover all Japanese/English pages, language switching, search, mobile layout, the icon, API specification and 404 page. See [GitHub's custom workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) for the publishing mechanism.

## Add or change a page

1. Add matching lowercase-hyphen Markdown paths under each language's `guide`, `legal`, `operations` or `developers`. Use `.mdx` when React imports/JSX are needed.
2. Set localized `title`/`description` and introduce audience/purpose.
3. Register both language sidebars in `rspress.config.ts` and add related links. Relative document links preserve language; use `withBase` for shared public assets.
4. Run `pnpm docs:check` for types, builds and internal page/anchor validation, and `pnpm check` for repository checks.
5. Verify page content, same-page language switching, search and mobile display in both languages.

Never paste real employee information, invitation links, secrets, connection credentials or audit data into public pages. Keep language page sets in sync.

## Refresh usage screenshots

Run from the repository root. Install Chromium on the first run.

```sh
pnpm --filter @kumibase/app exec playwright install chromium --only-shell
pnpm docs:screenshots
```

The command builds the app, starts a temporary SQLite database, and creates a fictional company, administrator and employee. It performs employee punches and a correction request, then opens the independent administrator’s review screen. It writes thirteen images per language to `apps/support/docs/public/screenshots/ja` and `en`. It does not use your local D1 or running server’s data. Temporary servers and databases are removed afterwards.

This command overwrites public image assets; normal E2E runs skip image generation. Visually inspect the images, defaults, saved history and button labels against the instructions before committing. Dates and work durations reflect capture-time examples and must not be copied into production records.

In Markdown, use a public image path such as `/screenshots/en/punch-ready.png` and descriptive alt text. Rspress adds the deployment base path. Keep Japanese/English counterparts and mobile views aligned. The support E2E command above also verifies image loading, language-specific paths, alt text and mobile overflow across the illustrated guides.

## Update sources and implementation

Distinguish legislation, administrative interpretation, company rules and product controls. Legal changes require primary publisher, article/circular, effective date, applicability and review date; update feature guides and the source directory together. English explanations retain Japanese primary links and must not imply authoritative English legislation.

Distinguish implemented UI, API-only, unsupported and unresolved interpretation. A roadmap/library type is not proof of an available workflow; an accessible link alone is not legal applicability review.

User guides belong here. Check current feature descriptions against implementation, API contracts and permanent tests, and legal explanations against official primary sources. Requirement IDs and model-coverage test contracts are in `tools/test/contracts/`. `docs/public/openapi.json` is copied from root `docs/api/openapi.json` at build/dev start: regenerate the app API first, never hand-edit the ignored copy.

See [Rspress getting started](https://rspress.rs/guide/start/getting-started) and [theme configuration](https://rspress.rs/api/config/config-theme).

## Reproducing primary data

National holidays come directly from the [Cabinet Office CSV](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html). The repository keeps the original, acquisition date, hash and attribution in `packages/jp/data/`. Kumibase processes this into a year index; it does not determine a company's statutory holidays. Run `pnpm data:check` to verify the generated index against the pinned original. It also runs during `pnpm check`.
