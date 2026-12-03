# Kumibase サポートサイト

利用者向けの機能・操作・法令根拠・導入運用をまとめるRspressサイト。本文は `docs/ja`・`docs/en`、ナビゲーションは `rspress.config.ts` にある。

リポジトリ直下から実行する。

```sh
pnpm install
pnpm docs:dev
pnpm docs:check
pnpm docs:build
pnpm --filter @kumibase/support preview
```

出力は `apps/support/dist`。サブパス配信時は `SUPPORT_BASE_PATH=/support/` 等を指定してビルドする。APIの同梱JSONはビルド時に正本からコピーし、手では編集しない。

## GitHub Pages

`.github/workflows/support-pages.yaml` で日本語・英語の静的サイトをビルドし、Pagesへ配信できます。初回はリポジトリの **Settings → Pages → Source → GitHub Actions** を選択してください。`main` への関連ファイルのpush、またはActionsの **Support Pages → Run workflow** でビルド・ブラウザ検証後に公開します。PRではビルドと検証だけを実行します。

公開パスは `/<リポジトリ名>/` です。公開URLは [日本語](https://myzkey.github.io/kumibase/)・[English](https://myzkey.github.io/kumibase/en/) です。独自ドメインを使う場合はworkflowの `SUPPORT_BASE_PATH` も配信先に合わせて変更してください。

```sh
SUPPORT_BASE_PATH=/kumibase/ pnpm docs:check
SUPPORT_BASE_PATH=/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
SUPPORT_URL=https://myzkey.github.io/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
```

公開資料は2026年12月1日時点の法令・実装確認を元に構成し、対応範囲・未提供機能を区別する。法的な説明は `docs/ja/legal/`・`docs/en/legal/` と公的な一次資料を照合して更新する。
