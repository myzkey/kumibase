---
title: セルフホストで導入
description: SQLite単一コンテナ、PostgreSQL Compose、WorkersとD1の配布形態と、導入から初期設定までを案内します。
---

# セルフホストで導入

アプリの配布と、このサポートサイトの配布は別です。このページのコマンドは、Kumibaseのリポジトリ直下で実行します。

## 配布形態を選ぶ

| 構成 | 特徴 | 運用で用意すること |
| --- | --- | --- |
| Node + SQLite | 単一コンテナと永続ボリューム | DB・鍵の保管、オンラインバックアップ、復元先 |
| Node + PostgreSQL | Compose等のDBとアプリ | 所有者/アプリロール、管理用バックアップ接続、DB運用 |
| Cloudflare Workers + D1 | WorkerとD1 | アカウント・DB・binding・secret・migration、クラウドでの復元確認 |

Kumibaseは開発中です。配布用レジストリの公開イメージやワンクリック導入の完成を前提にせず、ここでは手元のソースからビルドする手順を示します。

## ローカルのサンプル環境

Node.js 26.14.0（26系）とpnpmを用意し、リポジトリ直下で実行します。Cloudflareアカウントへのログインは不要です。

```sh
pnpm install
pnpm seed:local
pnpm dev:seed
```

[サンプル用ログイン画面](http://127.0.0.1:18793/login)を開きます。次の3アカウントを利用でき、共通パスワードは `kumibase-local-demo-123456` です。

| 役割 | メールアドレス | 操作例 |
| --- | --- | --- |
| 管理者 | `admin@kumibase.test` | 従業員・勤務設定、社員の申請の承認 |
| 社員 | `employee@kumibase.test` | 本人の打刻・勤怠確認・訂正申請 |
| 労務担当 | `hr@kumibase.test` | 従業員の勤怠・休暇・締めの確認 |

架空の会社、事業場・部署、従業員2名、9時〜18時の固定勤務制度、雇用条件・勤怠割り当て、就業規則・休日カレンダー、サンプルの対応範囲確認を作成します。入社日・初回の適用日は `2026-01-01` です。年休付与や過去の打刻・承認・締め実績は作りません。社員としてログインして打刻を試せます。管理者は従業員と紐付けていないため、本人打刻には社員アカウントを使います。

保存先は `apps/kumibase/.wrangler/local-seed` です。通常の `pnpm --filter @kumibase/app dev` が使うD1とは別です。通常の開発用データを見たい場合は通常のdevコマンド、サンプルを見たい場合は `pnpm dev:seed` を使い分けます。サンプル用サーバーを停止してからSeederを再実行してください。

同じサンプルがある場合は再利用し、既存の従業員名や保存済みの雇用条件・勤怠割り当てを上書きしません。途中まで作成された場合は、不足する設定を追加します。招待受諾前後の進捗もローカルに保存します。サンプル以外の会社や変更済みのログイン情報では処理を中止します。対応範囲の確認を手動で撤回した場合も、自動で再確認しません。

このプロファイルはループバック専用の開発サーバーで、公開済みのダミー認証情報を使います。本番用の設定・実データには使わないでください。設定は `apps/kumibase/scripts/local-seed/wrangler.jsonc`、Seederは `apps/kumibase/scripts/seed-local.ts` です。D1のmigrationは必ず `--local` で行い、リモートbindingも無効にしています。保存先はGitの管理対象外です。

## SQLiteの単一コンテナ

Dockerを用意し、初回に認証用秘密と個人情報鍵を生成します。**生成した値は安全な保管先に保存し、再起動時も同じ値を使います。** 以下の生成コマンドを再起動のたびに実行しないでください。

```sh
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
export KUMIBASE_PERSONNEL_KEY="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"

docker build -f apps/kumibase/Dockerfile -t kumibase:local .
docker run -d --name kumibase -p 8080:8080 --stop-timeout 15 \
  --log-driver local --log-opt max-size=10m --log-opt max-file=5 \
  -v kumibase:/data \
  -e BETTER_AUTH_SECRET \
  -e KUMIBASE_PERSONNEL_KEY \
  -e KUMIBASE_BASE_URL=http://localhost:8080 \
  kumibase:local
docker logs kumibase
docker exec kumibase cat /data/setup-token
```

Dockerビルドの中ではNodeを用意しますが、上の鍵生成例はホストのNodeを使います。自動生成トークンは非公開の `/data/setup-token` から取得し、ブラウザーで `http://localhost:8080/setup` を開きます。続いて [初期設定](../guide/setup.md) を行います。

本番公開ではHTTPSの公開URL、永続ボリューム、メール、バックアップと復元先を設定します。ボリュームを削除するとDBを失うため、更新はバックアップを確認して行います。

## PostgreSQLのCompose

正本はリポジトリの `apps/kumibase/compose.yaml` です。次の値を安全な環境変数や環境ファイルで用意してください。

- `KUMIBASE_DB_ADMIN_PASSWORD`：初期化用。
- `KUMIBASE_DB_OWNER_PASSWORD`：テーブル所有者・migration用。
- `KUMIBASE_DB_APP_PASSWORD`：通常のアプリ用。
- `BETTER_AUTH_SECRET`、必要なら `KUMIBASE_PERSONNEL_KEY`、公開URL。

接続URLに使うパスワードはURLで安全に扱える値を使うか、運用側で適切にエンコードします。ソースやコマンド引数に本物の接続資格情報を記録しないでください。

Composeの標準ファイルは配布イメージを参照します。ローカルビルドを使う場合は、先に `kumibase:local` をビルドし、次をリポジトリ直下の `compose.local.yaml` に保存します。

```yaml
services:
  app:
    image: kumibase:local
```

```sh
docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml up -d
docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml logs app
```

Composeでは `docker compose -f apps/kumibase/compose.yaml -f compose.local.yaml exec app cat /data/setup-token` で自動生成トークンを取得します。`app-data` ボリュームはログ・監査アーカイブ・生成トークン、`db` はPostgreSQLの原本です。更新時に両方を保持してください。

アプリ用接続とmigration用接続を分離し、通常のアプリをスーパーユーザーで動かさない構成です。PostgreSQLのRLSは追加の防御層として使用します。

## WorkersとD1

構成の正本は `apps/kumibase/wrangler.jsonc` です。Cloudflareのアカウント・D1を用意し、環境に合うbinding・公開URL・認証用secret・個人情報鍵等を設定してください。

配布スクリプト `pnpm --filter @kumibase/app deploy` は、ビルド、remote D1へのmigration、Worker配布を行います。実際のクラウドへ変更するコマンドなので、接続先とバックアップを確認して運用担当者が実行します。このドキュメントサイトをビルドしてもアプリを配備することはありません。

手順の最新情報は [D1公式ドキュメント](https://developers.cloudflare.com/d1/)・[WranglerのD1コマンド](https://developers.cloudflare.com/d1/wrangler-commands/)を参照してください。Miniflareでの試験は、本番D1の復元・配布確認の代わりではありません。

## 次に行うこと

[環境変数](./configuration.md)、[初期設定](../guide/setup.md)、[バックアップと復元](./backup.md)を確認し、既存の正式な勤怠・給与記録との照合を行ってください。

フレックス見込みを含む版へ更新するときは、DBスキーマ17のmigrationを適用します。ローカルD1はアプリを停止して `pnpm --filter @kumibase/app exec wrangler d1 migrations apply DB --local`、サンプルD1は `pnpm seed:local` で適用できます。既存の固定時間制の記録と、過去のフレックス設定の未確認状態は保持します。


この版では対応範囲の確認を版2へ更新しています。更新後は管理者が **設定 → この事業場の対応範囲を確認** で個別制限等の扱いを再確認してください。旧版の確認を新しい範囲への同意として転用しません。
