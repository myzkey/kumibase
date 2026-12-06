---
title: ドキュメントの更新方法
description: apps/supportのRspress起動・ビルド、ページ追加、根拠資料の見直しと既存設計文書の責任分担を説明します。
---

# ドキュメントの更新方法

このサイトのソースは `apps/support/docs/ja` と `apps/support/docs/en` です。日本語の既存URLを維持し、英語版は `/en/` に配置します。Rspressの標準テーマ、ローカル全文検索、モバイル向けナビゲーションを使います。

`theme/index.tsx` ではホームの機能カードに続けて本文を表示し、`styles.css` で配色・可読性を調整します。通常のページを追加する場合はテーマの変更は不要です。

## 起動・ビルド

リポジトリ直下から実行します。

```sh
pnpm docs:dev
pnpm docs:check
pnpm docs:build
pnpm --filter @kumibase/support preview
```

開発・previewのURLは起動ログを確認してください。開発サーバーは既定でlocalhostだけを待ち受けます。ビルド出力は `apps/support/dist` で、静的ファイルを配信できるホストへ配置できます。公開やデプロイはこれらのコマンドでは行いません。

サブパスに配信する場合は、たとえば `SUPPORT_BASE_PATH=/support/` を設定してからビルドします。配信先は末尾スラッシュ・静的HTML・404ページも含めて確認してください。

## GitHub Pagesへの公開

`.github/workflows/support-pages.yaml` は `/<リポジトリ名>/` を基準にビルドし、ブラウザ検証後にGitHub Pagesへ配信します。公開URLは [日本語](https://myzkey.github.io/kumibase/)・[English](https://myzkey.github.io/kumibase/en/) です。

初回はGitHubのリポジトリ設定で **Pages → Source → GitHub Actions** を選択します。関連ファイルを `main` へpushするか、**Actions → Support Pages → Run workflow** で公開できます。PRでは検証だけを行います。独自ドメインではworkflowの `SUPPORT_BASE_PATH` も合わせて変更してください。

```sh
SUPPORT_BASE_PATH=/kumibase/ pnpm docs:check
SUPPORT_BASE_PATH=/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
SUPPORT_URL=https://myzkey.github.io/kumibase/ pnpm --filter @kumibase/app exec playwright test e2e/support-i18n.test.ts
```

日本語・英語の全ページ、言語切替、検索、モバイル表示、アイコン・API仕様・404ページを確認します。GitHub Pagesへの配信方法は[GitHub公式のカスタムワークフロー](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)を参照してください。

## ページを追加する

1. 両言語で同じ小文字ハイフン区切りのパスを使い、`guide/`、`legal/`、`operations/`、`developers/` の適切な場所へMarkdownを追加します。ReactのimportやJSXが必要なページは `.mdx` にします。
2. `title` と `description` をfrontmatterに付け、冒頭で対象者と目的を説明します。
3. `rspress.config.ts` の両言語のサイドバーへ登録し、関連ページから内部リンクを追加します。
4. `pnpm docs:check` で型とビルドを確認します。内部ページ・アンカーのリンク検査も有効です。
5. 両言語でページ・同じページでの言語切替・検索・スマートフォン表示を確認します。

リポジトリ全体の `pnpm check` にもサポートサイトの検査を含めています。

画像や公開用ファイルは `docs/public` に置きます。本物の従業員情報、招待リンク、秘密や接続資格情報、監査データを記事へ貼り付けないでください。

## 操作ガイドの画面を撮り直す

リポジトリ直下で実行します。初回はChromiumをインストールしてください。

```sh
pnpm --filter @kumibase/app exec playwright install chromium --only-shell
pnpm docs:screenshots
```

アプリをビルドし、一時SQLiteデータベースで架空の会社・管理者・社員を作成します。社員の打刻・訂正申請と、別管理者の承認画面まで実際に操作し、日本語・英語の16画面ずつを `apps/support/docs/public/screenshots/ja`・`en` に保存します。既存のローカルD1や稼働中サーバーのデータは使いません。一時サーバーとデータベースは終了時に破棄します。

このコマンドは公開用の画像を上書きします。通常のE2E実行では画像更新をスキップします。画像を目視し、初期値・履歴・ボタン名と説明を照合してからコミットしてください。日付や勤務時間は撮影時の値で、画面例を本番の記録へ転記するものではありません。

Markdownの画像には `/screenshots/ja/punch-ready.png` のような公開パスと内容を説明する代替テキストを指定します。Rspressが配信先のベースパスを付けます。日英の対応画像と、スマートフォン幅での表示を揃えてください。上記のサポート用E2Eは、各ガイドで画像が読み込めること・言語別のパス・代替テキスト・モバイルのはみ出しも確認します。

## 根拠と実装を更新する

法令の原則、行政解釈、会社規程、製品仕様を明示的に分けます。法的な説明を変更する場合は、一次資料の掲載元、条文・通達名、施行日、対象条件、確認日を確認し、該当機能ページと資料一覧を更新します。

実装済み、APIのみ、対象外、専門家確認待ちを区別し、ロードマップや計算ライブラリの型だけを根拠に「画面で利用可能」と書かないでください。リンクが開くことだけで法的な適用確認が完了したとは扱いません。

## 実装と資料の更新

利用者向けの操作案内はこのサイトで管理します。現在の機能説明は実装・API契約・恒久テストと照合し、法令の説明は公的な一次資料を確認して更新します。法令要件のIDとモデル対応の検査条件は `tools/test/contracts/` にあります。

`docs/public/openapi.json` は `docs/api/openapi.json` からビルド・開発起動時にコピーします。同梱版を手で編集せず、アプリのAPI生成を先に実行してください。生成物はソース管理の対象外です。

参照：[Rspress公式ドキュメント](https://rspress.rs/guide/start/getting-started)・[テーマ設定](https://rspress.rs/api/config/config-theme)。

## 一次データの再現

祝日は[内閣府のCSV](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html)から取得し、リポジトリの `packages/jp/data/` に原本・取得日・ハッシュ・利用条件を保持します。Kumibaseが加工した暦年索引であり、会社ごとの法定休日を決めるものではありません。`pnpm data:check` で原本と生成物の一致を検証します。通常の `pnpm check` にも含まれます。
