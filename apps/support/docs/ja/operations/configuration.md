---
title: 環境変数・メール・公開URL
description: DB接続、認証・個人情報鍵、メールゲートウェイ、監査通知、Workersの非公開R2保存、プロキシ信頼境界を説明します。
---

# 環境変数・メール・公開URL

環境変数の正本はアプリ入口・構成ファイルです。NodeとWorkersでは設定場所が異なります。実際の秘密は環境ファイルやsecret管理で保管し、リポジトリへ追加しないでください。

## 主要な設定

| 変数                              | 用途                                                                    |
| --------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                    | NodeのSQLiteまたはPostgreSQL接続。D1はbinding                           |
| `KUMIBASE_MIGRATION_DATABASE_URL` | PostgreSQLの所有者・migration用接続を分離する場合                       |
| `BETTER_AUTH_SECRET`              | 認証用秘密。再起動後も保持                                              |
| `KUMIBASE_BASE_URL`               | 実際の公開URL。Cookie・Origin・招待リンク等に関係                       |
| `KUMIBASE_PERSONNEL_KEY`          | 個人情報の暗号鍵。32バイト乱数をbase64url・パディングなしの43文字へ変換 |
| `KUMIBASE_SETUP_TOKEN`            | 明示的な初期登録トークンを運用側で設定する場合                          |
| `KUMIBASE_TENANCY`                | 配布形態のtenantモード。単一/複数の設計と一致させる                     |
| `KUMIBASE_VERSION`                | 配布版の識別。使用するアプリ版を運用記録に残す                          |

個人情報鍵が未設定の場合、対象の保存・閲覧APIを無効にします。不正な形式は起動時に拒否します。鍵を変えて既存暗号文が読めなくならないよう、DBとは別に安全に保管してください。既存データの鍵ローテーションは未提供です。

## メールゲートウェイ

`KUMIBASE_MAIL_URL`、`KUMIBASE_MAIL_FROM`、必要なら `KUMIBASE_MAIL_TOKEN` を設定します。URLはHTTPSを基本とし、localhostの開発用HTTPだけを例外とします。TOKENはBearerヘッダで送り、URLに資格情報を埋め込みません。

ゲートウェイへPOSTするJSON契約は次の形です。

```json
{
  "from": "hr@example.jp",
  "to": "worker@example.jp",
  "subject": "招待",
  "text": "メッセージ本文"
}
```

これは自社SMTP等につなぐHTTPアダプター契約です。任意のメール配信サービスのAPIへそのまま接続できるとは限りません。2xxを受理とし、結果が不明な送信をアプリが無条件に自動再送しないため、ゲートウェイ側でも重複・到達を管理します。

招待は送信できない場合でも発行済みリンクを手渡せます。パスワード再設定は送信設定が必要です。メールの本文・招待や再設定のリンク・接続トークンを通常ログへ出さない運用にしてください。

## 監査の異常通知

`KUMIBASE_AUDIT_ALERT_EMAIL` とメール設定を用意します。定期処理は監査の封印・検証・未封印滞留を確認し、異常を重複抑止して通知します。メールが使えない場合のログも監視担当者が確認してください。

これは監査異常の監視です。36協定の予兆をメールで自動配信する機能とは異なります。

複数の更新や定期処理で封印が重なった場合は、チェーンの先頭を条件付きで更新し、監査記録と同じDB処理で確定します。D1では [batchの原子的な確定・ロールバック](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) を使います。他の封印処理が先へ進んだ競合は、読み直して待機間隔を増やしながら再試行します。同じ先頭で進捗のない競合は既定20回で失敗し、それ以外のDB障害も成功扱いにしません。未封印の原本を残し、次の定期処理でも封印・整合性を確認します。エラー対応のために監査記録やチェーンの先頭を手動で削除・巻き戻さないでください。

## WorkersのR2保存

Cloudflare版では、非公開R2バケットを `LOGS` bindingへ接続すると、監査アーカイブとHTTP・定期処理の実行結果を保存します。`LOGS` は文字列の環境変数や公開URLではなく、R2のbindingです。`apps/kumibase/wrangler.jsonc` の `r2_buckets` で、利用するバケットを指定します。

```jsonc
"r2_buckets": [
  { "binding": "LOGS", "bucket_name": "kumibase-private-logs" }
]
```

バケット名は自社のものへ置き換えます。bindingの設定は [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) を参照してください。バケットの `r2.dev` 公開アクセスを無効にし、公開用のカスタムドメインも接続しません。bindingからの保存に公開URLは不要です。[R2の公開設定](https://developers.cloudflare.com/r2/buckets/public-buckets/)はそれぞれ独立しているため、両方を確認してください。

同じバケット内で用途を分けます。

| prefix                  | 内容                                                                       |
| ----------------------- | -------------------------------------------------------------------------- |
| `audit/v1/`             | 封印済み監査の追記用アーカイブ。tenant・連番・チェーンhashを含むJSON Lines |
| `audit-checkpoints/v1/` | 監査の送信済み連番等。再送のため更新する進捗JSON                           |
| `runtime/v1/`           | HTTP・定期処理の1実行につき1件のJSON                                       |

監査アーカイブには監査レコードの識別子・業務情報が含まれます。閲覧権限を保守担当者に限定します。D1は引き続き監査の原本・検索・チェーン検証に使います。R2は独立した保存先であり、DBや暗号鍵のバックアップの代わりではありません。保持とBucket Lockは [バックアップ・更新・移行](./backup.md#r2の監査アーカイブと実行ログ) に従って用途別に設定します。

実行ログは、実行ID・エラー照合用の相関ID、開始・終了時刻、所要時間、結果区分を保存します。HTTPでは許可したmethod、固定分類のroute、status、取得できた場合は既知の許可リストにあるProblem codeを加えます。生のconsole全文、例外のmessage・stack、URL全文・query、header、リクエスト・レスポンス本文、氏名・メールや利用者・従業員・tenantのIDは実行ログに保存しません。R2の実行ログはWorkers Logsの全文コピーではありません。

記録対象は、Workerの `fetch` / `scheduled` に到達し、完了イベントを書き込めた実行です。CloudflareがWorkerを経由せず直接返す静的アセット、Worker起動前の障害、CPU制限や強制終了等は捕捉できない場合があります。全アクセス・全例外を保存する保証ではないため、Cloudflare側の監視も併用します。

既存の毎分1本のCronで、監査の封印・検証とアーカイブ送信を共用し、その実行結果も記録します。別のCronを追加する必要はありません。`LOGS` が未接続ならR2保存を省略し、DB監査と既存のWorkers Logsによる記録を続けます。R2書込みの失敗もWorkers Logs側で監視してください。

2026年12月2日確認の [Workers制限](https://developers.cloudflare.com/workers/platform/limits/) は、FreeでCronがアカウント全体5本、CPU時間が1実行10msです。1本のCronにまとめてもCPU・D1・R2の利用量制限は別に受けます。本番データ量で無料枠内に収まるかは未実測のため、処理時間と送信待ちの監査件数を確認してプランを判断します。

100件の上限は1回のアーカイブ送信分です。既存の封印処理は未封印の滞留全体、チェーン検証は封印済み履歴全体を扱うため、Cron全体の処理量が100件に制限されるわけではありません。長大な履歴での本番CPU使用量の計測と、制限を超える場合の処理の分割・実行基盤の見直しは別途必要です。

## リバースプロキシと接続元IP

Nodeは既定でソケットの相手先IPを使い、任意の `X-Forwarded-For` を信頼しません。管理するプロキシの背後だけで使う場合は、`KUMIBASE_TRUST_PROXY=1` と `KUMIBASE_IP_HEADER=x-forwarded-for` 等を設定します。

その場合はプロキシが外部の同名ヘッダを削除・上書きし、アプリへの直接接続を遮断する必要があります。ヘッダ名だけを指定した起動は拒否します。WorkersではCloudflareが提供する接続元情報を使います。

## 初期登録と再起動

公開URL、認証秘密、個人情報鍵、DBを再起動・復元後も整合させます。初期登録のトークンと招待リンクの共有先を管理し、必要な担当者だけが利用できるようにします。[権限・招待](../guide/permissions.md)と [復元](./backup.md)も確認してください。

## Webhookの送信設定

`KUMIBASE_WEBHOOK_HOSTS` に運用者が信頼する受信先の完全なホスト名をカンマ区切りで指定します（例：`hooks.example.jp,events.partner.example`）。DNSと受信先の管理を信頼できるホストだけを許可し、利用者が自由に作成できるホストやワイルドカードは使わないでください。未設定では登録・配送を無効にします。

Webhookの署名鍵は、既存の `KUMIBASE_PERSONNEL_KEY` を用途別コンテキストで使い暗号化します。この永続鍵が未設定でもAPIキーの発行・利用は可能ですが、Webhookは利用できません。暗号鍵の変更は既存Webhookの復号にも影響するため、バックアップと合わせて管理してください。

Nodeでは環境変数またはComposeの同名変数で設定します。Nodeの配送はDNSの全解決結果を検査し、プライベート・予約アドレスを拒否し、検査したアドレスへ接続を固定します。WorkersではWranglerの `vars` に同名変数を設定し、Cloudflareの外向きfetchとホスト許可を使います。Nodeと同じDNS固定処理ではないため、運用者が管理・信頼する公開ホストだけを許可してください。プライベートサービスへ到達するVPC・プロキシ等を汎用配送経路として追加しないでください。

送信はHTTPSのみ、リダイレクト禁止、応答本文は読み込まず破棄します。鍵や署名・送信本文を通常ログへ出しません。APIキーと署名鍵は設定画面で一度だけ表示します。[管理画面と受信側の検証手順](../developers/index.mdx#外部apiとwebhook)を参照してください。

外部連携の保存にはschema 15の `0015-external-integrations.sql` が必要です。Nodeは通常の起動時にmigrationを適用します。Workersの本番は既存のdeployスクリプトに含まれる `wrangler d1 migrations apply DB --remote`、通常のローカルD1は `wrangler d1 migrations apply DB --local` で適用してください。ローカルSeeder用D1はサーバーを止めて `pnpm seed:local` を再実行します。対象DBのバックアップと、接続先・プロファイルを確認してから適用してください。
