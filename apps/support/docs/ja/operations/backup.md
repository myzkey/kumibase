---
title: バックアップ・更新・移行
description: SQLiteとPostgreSQLのnative復元、可搬アーカイブ、D1の長期保管、R2監査・実行ログの保持と再送、DBと鍵・認証の整合を案内します。
---

# バックアップ・更新・移行

バックアップには従業員名・認証情報等が含まれます。DB、個人情報鍵、認証秘密、利用したアプリ版と運用設定を、それぞれ適切に保管します。

## Nodeの保守コマンド

リポジトリ直下では次を使います。`DATABASE_URL` は対象DBを指す環境変数として設定済みとし、秘密をコマンド本文に直接埋め込まないでください。

```sh
pnpm --filter @kumibase/app maintenance backup /safe/backup.sqlite
pnpm --filter @kumibase/app maintenance doctor
pnpm --filter @kumibase/app maintenance audit-verify
```

ビルド後は `node apps/kumibase/dist/node/maintenance.mjs ...`、コンテナ内の `/app` では `node dist/node/maintenance.mjs ...` を使えます。

## SQLite

オンラインバックアップAPIで一貫したコピーを取り、既存出力を上書きしません。稼働中のDB本体だけをOSのコピーで取り出すと、WAL等と不整合になる可能性があります。[SQLite公式資料](https://www.sqlite.org/backup.html)も参照してください。

復元時はサーバーを停止し、`DATABASE_URL` を**存在しない別のDBパス**へ変更して実行します。

```sh
pnpm --filter @kumibase/app maintenance restore /safe/backup.sqlite
pnpm --filter @kumibase/app maintenance doctor
pnpm --filter @kumibase/app maintenance audit-verify
```

起動時の未適用migrationでは移行前コピーも作りますが、別ホストへの定期バックアップの代わりではありません。

## PostgreSQL

互換性のある `pg_dump`・`pg_restore` と、RLSによる行欠落が起きない管理用接続を用意します。必要なら `KUMIBASE_PG_BIN` で道具の場所を指定します。小さいアプリコンテナへの同梱は前提にしていません。

```sh
pnpm --filter @kumibase/app maintenance backup /safe/kumibase.dump
```

native形式の復元先は空のDBです。単一トランザクション・エラー時停止で復元し、所有者/アプリロール、RLS、監査、復号を確認します。ロール等のクラスタ設定やPITRは運用基盤で別途用意します。[PostgreSQL公式のpg_dump](https://www.postgresql.org/docs/18/app-pgdump.html)を参照してください。

## DBをまたぐ可搬形式

SQLiteとPostgreSQL間の移行には、同じschema版の空の宛先に対して可搬アーカイブを使えます。

```sh
# 移行元をDATABASE_URLへ設定
pnpm --filter @kumibase/app maintenance export /safe/kumibase-portable.tar
# 空の移行先をDATABASE_URLへ設定し直す
pnpm --filter @kumibase/app maintenance import /safe/kumibase-portable.tar
```

| 項目         | 可搬形式の扱い                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------- |
| 業務データ   | ID・暗号化個人情報・打刻・締め原本・監査・未来設定原本/訂正を保持                              |
| 検証         | schema、tenant、列、件数、SHA-256、監査、締め原本等を確認                                      |
| 個人情報鍵   | 同じ鍵を別に用意。鍵が違う/不足する場合は拒否                                                  |
| 認証秘密     | パスワードhash・セッション・TOTP等は除外。利用者レコードは保持                                 |
| 移行後の認証 | 公開前にメールを整え、パスワード再設定・MFA再登録を行う                                        |
| 制限         | archive全体256MiB、1行4MiB、manifest1MiB。旧schemaの自動変換・資格秘密を含める可搬形式は未提供 |

archive自体は暗号化しません。保管先・転送経路を保護します。ハッシュは破損検知で、攻撃者が内容とmanifestを一緒に変えた場合の署名による真正性保証ではありません。認証秘密を含め同じDB製品へ戻す用途はnativeバックアップと区別します。

## D1

[D1公式コマンド](https://developers.cloudflare.com/d1/wrangler-commands/)に従ってSQLエクスポートを取得し、別管理領域へ暗号化・世代保管します。[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)の復元窓だけを、法定の長期保管の代わりにはしません。

Nodeの可搬CLIはremote D1への直接接続機能ではありません。本番の復元は先に検証用DBで行い、対応するWorker・schema版を揃えます。

## Nodeの運用ログと監査アーカイブ

Docker版では `/data/logs/runtime` のJSONL運用ログと、`/data/log-archive` の監査アーカイブ・進捗を永続化します。Composeの `app-data` を保持し、PostgreSQLの `db` ボリュームとは別にバックアップしてください。単一コンテナは `/data` の永続ボリュームに両方が入ります。作成中のファイルを部分的にコピーする方式ではなく、アプリ停止後のコピーや整合したストレージスナップショットを使います。停止時はログの書込み完了を待ちます。

監査のバッチと `audit-checkpoints/v1/` は同じ時点の組として保管します。DBを過去時点へ戻すと進捗がDBより先行する場合があり、その場合はアーカイブを停止します。復元後にDBの封印済み末尾・進捗・保存済みJSONLの整合を確認し、エラーを隠すために進捗だけを削除・巻き戻さないでください。ファイルの通常権限はアクセス制限であり、管理者による改変まで禁止するWORM機能ではありません。

運用ログの自動削除はruntimeファイルだけが対象です。監査アーカイブ、DB原本、暗号鍵、自動生成セットアップトークンの保持方針は別です。バックアップ先にも必要な権限と暗号化を設定し、トークンや個人情報を共有ログへ混ぜないでください。別サーバー/S3へ転送する場合は、運用側のバックアップ・ログ収集基盤を設定します。[Nodeログの設定](./configuration.md#nodeオンプレ版のログ)を参照してください。

## R2の監査アーカイブと実行ログ

Cloudflare版の `LOGS` bindingは [非公開バケット](./configuration.md#workersのr2保存) を使います。R2の監査アーカイブは封印済み監査の写しです。D1には引き続き監査原本を保存し、検索とチェーン検証を行います。R2の内容だけから業務DBを復元する機能はありません。D1のバックアップ、個人情報鍵、認証秘密、アプリ版・設定の保管も続けます。

### 保存形式と再送

| 用途           | オブジェクトキーと形式                                                            |
| -------------- | --------------------------------------------------------------------------------- |
| 監査アーカイブ | `audit/v1/<tenant UUID>/<20桁の開始連番>-<20桁の終了連番>-<末尾chain hash>.jsonl` |
| 監査送信の進捗 | `audit-checkpoints/v1/<tenant UUID>.json`                                         |
| 実行ログ       | `runtime/v1/YYYY/MM/DD/<http または scheduled>/<実行ID UUID>.json`                |

監査は既存Cronの1回につき、tenantごとに最大100件の封印済みレコードを送ります。JSON Linesの先頭行は形式・版・tenant・連番範囲・前後のチェーンhash・件数・レコード部分のSHA-256を持つメタデータで、以降が監査レコードです。未封印のレコードは送りません。1バッチは最大4MiBで、超過時はレコードを捨てず送信を停止します。送信量に上限があるため、エラーと滞留件数も監視します。

アーカイブは新規作成のみとし、同じキーがある場合はサイズ・hash・内容の一致を確認して再利用します。不一致なら上書きせず停止します。送信に失敗した場合は進捗を進めず、D1の原本から次回Cronで再送します。進捗は最終連番・hash・オブジェクトキーを持ち、ETagによる条件付き更新で競合を検出します。進捗更新だけが失敗した場合も、次回は既存の同一アーカイブを検証して再利用します。不正な形式の進捗を初期状態とみなして処理を続けません。

D1を過去時点へ復元した場合は、R2の進捗がD1より先になることがあります。その場合やチェーンが一致しない場合は送信を停止します。復元演習ではD1の封印済み末尾とR2の進捗・アーカイブも照合し、進捗を安易に削除・書き換えてエラーを隠さないでください。

実行ログは1実行1件、最大4,096バイトのJSONです。キーの日付は実行開始時のUTC日付で、開始・終了時刻もUTCです。定義した結果・相関ID等だけを保存し、入力本文や生のエラー全文は含めません。書込み失敗は `runtime_log_write_failed` と実行IDをWorkers Logsに残します。HTTPの書込みは `ctx.waitUntil()` に渡しますが、永続的な送信待ちキューや自動再送はありません。タイムアウトやWorkerの強制終了では欠落する場合があります。監査アーカイブの次回Cron再送とは保証が異なります。[waitUntilの公式仕様](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil)も確認してください。

### 保持期間とBucket Lock

監査の変更・削除を抑止する場合は、[Bucket Lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) の対象prefixを **`audit/` のみに限定**します。`audit-checkpoints/` は毎回更新するため、ロックしてはいけません。prefixなしの全バケットロックも避けます。運用者によるロック設定の変更まで防ぐ絶対的な改ざん防止保証ではないため、管理権限と変更履歴も管理してください。

`runtime/` の保持期間と [Lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) による削除は、障害調査の必要性・個人情報管理・費用を踏まえて会社が決めます。実行ログの保存期間を法定帳簿と同一とは扱いません。自動削除を使う場合は `runtime/` に限定したルール等で範囲を明示し、監査アーカイブや進捗を意図せず削除しないよう確認します。監査についても法定帳簿本体の保存とは区別して保持方針を決め、ロックとLifecycleの競合時はロックが優先する点を確認してください。

## 復元後と更新時に確認する

従業員数、直近の原打刻、締め連番、帳簿、個人情報の復号、監査チェーン、給与CSVの同版ハッシュを確認してから接続先を切り替えます。未封印の監査があれば通常起動後の封印を待って再確認します。

更新は、版の確認→バックアップ→対応するアプリとmigration→doctor・監査・業務確認の順で行います。アプリより新しいDBを古いコードで動かすことは拒否します。元DBとバックアップは切替検証の時点で削除しません。

ローカルのSQLite/PG復元・往復移行とD1の共通契約は試験していますが、本番D1、利用環境のメール・給与ソフト・復元演習は別途確認が必要です。保管年数は [保存の根拠](../legal/records.md) を参照してください。
