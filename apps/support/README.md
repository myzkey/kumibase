# Kumibase サポートサイト

利用者向けの機能・操作・法令根拠・導入運用をまとめるRspressサイト。日本語の本文は `docs/`、ナビゲーションは `rspress.config.ts` にある。

リポジトリ直下から実行する。

```sh
pnpm install
pnpm docs:dev
pnpm docs:check
pnpm docs:build
pnpm --filter @kumibase/support preview
```

出力は `apps/support/dist`。サブパス配信時は `SUPPORT_BASE_PATH=/support/` 等を指定してビルドする。APIの同梱JSONはビルド時に正本からコピーし、手では編集しない。

公開資料は2026年12月1日時点の法令・実装確認を元に構成し、対応範囲・未提供機能を区別する。法的な説明は `docs/ja/legal/`・`docs/en/legal/` と公的な一次資料を照合して更新する。
