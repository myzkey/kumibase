# kumibase

日本の企業のバックオフィス(人事労務・勤怠・給与・経費精算・IT資産管理など)を統合する、セルフホストできる OSS。最初の業務モジュールは勤怠管理。

**状態: 開発中(0.0.1)**。本人打刻、訂正・休暇の申請と多段承認、年休・休業管理、36協定の実績・予兆、月次締めと理由付き解除、帳簿・給与CSV、旧版との差分と給与受領申告を操作できる。未来設定の理由付き差替え・取消、労働条件通知書の作成用ひな形・交付/受領の記録、保存棚卸し・保全も扱う。初期の運用対象は日本時間・固定時間制・週40時間・毎週固定の法定休日・入社日基準の年休付与に制限する。事業場ごとに、一般業種・通常の労働者・他社労働時間なし等の適用条件を担当者が資料付きで確認し、確認を撤回すると打刻と締めを停止する。確認済みの1〜3か月フレックスは、打刻・清算期間全体の見込み・予定試算・実績の締め・給与CSVに対応する。妊産婦・育児・介護の個別条件と産休の期間、時短・時間休・複数月の休業を記録・検証する。変形制、異なる起算の異動、同月に同じ事業場へ戻る異動などは自動運用の対象外。法令適合性と本番配備の完了を意味しない。

[対応範囲](apps/support/docs/ja/guide/scope.md) / [法令と根拠資料](apps/support/docs/ja/legal/index.md) / [バックアップ・復元](apps/support/docs/ja/operations/backup.md)

会社ごとの36協定の日別上限・対象従業員・休日労働条件は「設定」「締め・出力」から登録できる。変更履歴と確定原本を保持し、実績を照合する。[36協定の設定と確認](apps/support/docs/ja/legal/overtime.md)を参照。

利用者向けドキュメントは [apps/support](apps/support/README.md) のRspressサイトにまとめる。`pnpm docs:dev` で機能・操作・対応範囲・法令の一次資料を確認できる。

公開サポートサイト: [日本語](https://myzkey.github.io/kumibase/) / [English](https://myzkey.github.io/kumibase/en/)。

## 特徴

- **3つの配布形態**: SQLite の単一コンテナ、PostgreSQL の Docker Compose、Cloudflare Workers + D1(ADR-0003・0007・0015)
- **オニオンアーキテクチャと DDD**: DB・認証・メールを差し替えても、不変条件はドメインに残る(ADR-0014)
- **テナント分離**: アプリ層で分離し、PostgreSQL では RLS を追加の防御層にする(ADR-0004)
- **監査ログ**: 業務の変更と同時に追記し、ハッシュチェーンで改ざんを検出する(ADR-0006)
- **認証**: Better Auth でセルフホストの中で完結。招待制(ADR-0012)
- **勤怠の計算ライブラリ**: 実績は秒単位で記録する。法定内・時間外・月60時間超・深夜・法定休日。固定・フレックス(1〜3か月)・1か月変形、有給・36協定の部品を持つ。フレックスの総枠の端数は清算期間全体で扱い、計算部品の存在と初期の運用対象を分ける。根拠は[労働時間・休憩・休日](apps/support/docs/ja/legal/working-time.md)を参照

## 動かす

### 単一コンテナ(SQLite)

```sh
docker build -f apps/kumibase/Dockerfile -t kumibase .
docker run -d -p 8080:8080 -v kumibase:/data --stop-timeout 15 \
  --log-driver local --log-opt max-size=10m --log-opt max-file=5 \
  -e BETTER_AUTH_SECRET="$(openssl rand -base64 32)" \
  -e KUMIBASE_BASE_URL=http://localhost:8080 \
  -e KUMIBASE_PERSONNEL_KEY \
  --name kumibase kumibase
docker exec kumibase cat /data/setup-token   # 自動生成トークンを http://localhost:8080/setup で入力する
```

### Docker Compose(PostgreSQL)

[apps/kumibase/compose.yaml](apps/kumibase/compose.yaml) を参照。必要な環境変数は `KUMIBASE_DB_ADMIN_PASSWORD`(初期化用のスーパーユーザー)・`KUMIBASE_DB_OWNER_PASSWORD`(テーブルの所有者)・`KUMIBASE_DB_APP_PASSWORD`(アプリ)・`BETTER_AUTH_SECRET`。

オンプレ版はJSONの実行・エラーログを標準出力と `/data/logs/runtime` に保存する。既定は1ファイル10MiB・最大10ファイル・30日で、容量・世代数・日数のいずれかの上限で整理する。監査アーカイブと進捗は `/data/log-archive` に保存し、運用ログの削除対象に含めない。[ログの設定と保持](apps/support/docs/ja/operations/configuration.md#nodeオンプレ版のログ)を参照。

### Cloudflare Workers + D1

`apps/kumibase` を Vite でビルドし、wrangler で配備する(`pnpm --filter @kumibase/app deploy`)。Deploy ボタン用の配備用リポジトリは準備中(ADR-0015)。

## 個人情報の暗号鍵

生年月日・住所や個別就業制限・産休条件の API を使う場合は、`KUMIBASE_PERSONNEL_KEY` を設定する。32バイトの乱数を base64url(パディングなし、43文字)にした値を使う。例えば `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` で生成できる。

Node/Compose では環境変数、Workers では secret として渡す(`pnpm --filter @kumibase/app exec wrangler secret put KUMIBASE_PERSONNEL_KEY`)。未設定なら個人情報 API と個別就業制限・産休条件の保存が無効になり、不正な形式の鍵は起動時に拒否する。認証用の `BETTER_AUTH_SECRET` と分け、再起動後も同じ値を使う。DB のバックアップと合わせて、鍵も DB と別の安全な場所に保管する。既存データを別の鍵へ移すローテーションはまだ実装していない。

## 画面の使い方

初期登録と管理者の招待受諾が終わったら、次の順で準備する。

1. **設定**で事業場・必要な部署・勤務制度を登録し、事業場の就業規則と休日カレンダーを保存する。適用条件を資料付きで確認する。初回の規則は月度の初日、制度と暦は従業員の入社日までに適用される日から設定する
2. **従業員台帳**で従業員を登録し、雇用条件と勤怠の割り当てを保存する。初回は入社日から。管理者でも自分自身の条件は編集できないため、別の担当者に設定してもらう
3. **ユーザーの招待**で紐付ける従業員を選び、本人を招待する。外部の専門家は、閲覧用の別の招待区分を使う
4. 本人のアカウントで **打刻**を開く。**自分の勤怠**では月度を選び、日付から勤務区間・休憩・警告の詳細を確認する。管理者・労務担当・外部の専門家は全員の勤怠を閲覧できる

打刻時刻はサーバーから取得する。通信が途切れた場合は、画面の「前回の打刻を再送して確認」で同じ記録の結果を確認できる。再読み込み後も元の時刻・キーを保持する。PC・スマートフォンに対応し、幅の広い勤怠表は横にスクロールできる。個人情報のタブは管理者・労務担当だけに表示し、暗号鍵が未設定なら保存・閲覧の設定を案内する。

未来の設定版は、開始前だけ理由付きで差替え・取消できる。元の値と訂正履歴を保持し、開始当日・過去・初回版の取消・締め済み月への変更は拒否する。週起算日・給与締め日の移行は未対応。参照中の勤務制度の所定時間や曜日が変わる場合は、新しい勤務制度を作って未来の勤怠割り当てで切り替える。

給与の差分と受領申告は、締め連番とCSVハッシュに結び付く。実際の給与ソフトへの取込み成功や給与金額の正しさを自動確認する機能ではない。労働条件の交付記録も、外部資料の参照とハッシュを保存するもので、法的に完成した契約の認証や実送信を行わない。保存棚卸しは担当者申告で、自動削除・匿名化の許可には使わない。

36協定の8割到達・月途中の予測は日常の画面/APIで確認できる。36のメール/push自動配信ジョブは未提供。監査改変検知の定期処理とは別の機能として扱う。

Cloudflare版は非公開R2の `LOGS` bindingを接続すると、封印済み監査のアーカイブと、機密情報を除いたエラー・実行ログを保存する。既存の監査Cron 1個を共用する。[設定手順と保存範囲](apps/support/docs/ja/operations/configuration.md#workersのr2保存)を参照。

## フレックスの見込み

管理者・労務担当者は全従業員の見込みを一覧で並べ替え、選んだ人・月度のカレンダーを開ける。対象外や未計算は0時間と区別する。勤怠一覧・自分の勤怠の月間カレンダーに実績・予定・年休・休日・未打刻を表示し、日付を選んで予定を変更できる。時間外見込み、法定総枠までの残り、契約時間までの残り、不足見込みを表示する。今後の実労働予定を変えて再試算できる。当日の勤務中の時間はサーバー時刻まで含み、仮の退勤や予測を実績へ保存しない。対象範囲・設定・制約は [フレックス見込みガイド](apps/support/docs/ja/guide/punch.md#フレックスの時間外見込み) を参照。

## 勤怠 API

HTTP の入力・出力は Zod のスキーマを使い、OpenAPI 3.1・画面用の型と送信先を生成する。[API仕様](docs/api/openapi.json)と[開発・連携](apps/support/docs/ja/developers/index.mdx)を参照。稼働中は `GET /api/openapi.json` で取得できる。`pnpm check` は生成漏れも検出する。

設定の手順・エンドポイント・制約は [設定ガイド](apps/support/docs/ja/guide/settings.md)と[開発・連携](apps/support/docs/ja/developers/index.mdx) を参照。設定 → 従業員との割り当て → 本人の打刻 → 日次・月次集計まで HTTP で操作できる。本人の打刻には `Idempotency-Key` が必須。同じ操作の再送には同じキーを送り、新しい操作には新しいキーを使う。

## MCP連携

読み取りと保存しないフレックス試算をローカルのstdio MCPから利用できる。既存APIの本人・会社・役割の認可を使い、打刻・承認・設定変更のツールは公開しない。

```sh
pnpm mcp:build
pnpm mcp:login --base-url http://127.0.0.1:18793
# ホストから node /absolute/path/to/kumibase/apps/mcp/dist/main.mjs serve を起動
pnpm mcp:logout
```

[接続設定・ツール・認証情報の扱い](apps/mcp/README.md)と[日英の連携ガイド](apps/support/docs/ja/developers/index.mdx#mcp連携読み取り保存しない試算)を参照。試算をKumibaseへ保存しないことと、AIホストの会話保存設定は別に扱う。

## 外部API・Webhook

管理者の「外部連携」で、会社と発行者に紐付く期限・操作範囲付きAPIキー、Webhookの通知先・イベント・署名鍵、配信履歴・再送を管理できる。外部APIは `/api/external/v1` の読み取り・非保存試算だけを公開し、更新は受け付けない。Webhookは業務変更と同じcommitで配送待ちを作成し、変更後のバックグラウンド処理と既存の定期処理で送信・再試行する。Cronは追加しない。

Webhookには `KUMIBASE_PERSONNEL_KEY` と、運用者が信頼する受信先の完全なホスト名を列挙した `KUMIBASE_WEBHOOK_HOSTS` が必要。設定がなくても外部APIキーは使える。[設定・操作・APIと署名の契約](apps/support/docs/ja/developers/index.mdx#外部apiとwebhook)を参照。

## 構成

トップレベルは `apps/` と `packages/`。層は各 `package.json` の `kumibase.layer` で宣言し、依存の向きをテストで検査する(ADR-0001・0014)。

```
apps/kumibase                    API(Hono)+ 画面(React)、Node と Workers の入口
apps/mcp                         読み取り・保存しないフレックス試算のstdio MCPサーバー
packages/api-contract            APIスキーマ・公開エラー辞書の共有契約
apps/support                     Rspressの利用ガイド・法令根拠・導入運用ドキュメント
packages/platform-domain         値オブジェクト・集約・リポジトリのインターフェース
packages/platform-application    ユースケース・ポート・契約テスト
packages/attendance-*            勤怠の集約・計算(集計・有給・36協定)・ユースケース・作業単位
packages/jp                      日本の法令(規則のポートを実装)
packages/db-sql / db-sqlite / db-postgres   リポジトリと DB の実行部
packages/auth-better-auth        認証の境界
packages/datetime                日付・時刻
```

React画面の `apps/kumibase/src/client/` はFeature-Sliced Designで構成する。依存は `app → pages → widgets → features → entities → shared` の下方向に限定し、他スライスの公開APIは `index.ts` から参照する。層・スライスの境界と循環参照は `pnpm check` で検査する。[画面の構成と開発ルール](apps/support/docs/ja/developers/index.mdx#フロントエンドの構成)を参照。

## 開発

```sh
pnpm install
pnpm check       # API・型・lint・整形・サポートサイト・テストを検査
pnpm lint:i18n  # 日英辞書のキー・型・空の文言・埋め込み変数を検査
pnpm lint:unused # Knipで未使用ファイルを検査（lint・check・pre-commit・CIにも含む）
pnpm test:coverage # 単体・結合テストの実行範囲をcoverage/へ出力
pnpm docs:dev    # 利用者向けサポートサイト
pnpm docs:build  # サポートサイトを静的ファイルへ出力
pnpm --filter @kumibase/app types:worker  # Workers の束縛型を生成(config を変えたとき)
pnpm --filter @kumibase/app dev   # 画面と API(Workers の環境)を開発サーバーで動かす
pnpm --filter @kumibase/app build
pnpm --filter @kumibase/app exec playwright install chromium # 初回だけ
pnpm --filter @kumibase/app test:e2e # アプリ・サポートサイトのビルド後、一時DBとローカルサーバーで検証
```

### 形式検証PoC

月60時間超の算術と法令の施行日選択を、開発・CI専用のLean 4とPBTで検証する。`pnpm formal:verify` の準備・再現手順と保証範囲は [formal-verification/README.md](formal-verification/README.md)、調査・方式比較は [導入調査報告](docs/reviews/formal-verification/report.md)を参照。通常の `pnpm check` はLeanを要求しない。

### ローカル用Seeder（D1）

```sh
pnpm seed:local   # サンプル専用D1へ投入。再実行時は既存データを再利用
pnpm dev:seed     # http://127.0.0.1:18793/login
```

管理者 `admin@kumibase.test`、社員 `employee@kumibase.test`、労務担当 `hr@kumibase.test` を作成する。共通パスワードは `kumibase-local-demo-123456`。架空の会社・従業員2名・事業場・部署・固定勤務制度と必要な初期設定を用意し、社員として打刻を試せる。

保存先は `apps/kumibase/.wrangler/local-seed` で、通常の開発用D1とは分離する。サンプル用サーバーを停止してから再投入する。公開済みのダミー認証情報を使うローカル専用プロファイルのため、本番には使用しない。[データの範囲と再実行の説明](apps/support/docs/ja/operations/install.md#ローカルのサンプル環境)を参照。

Node.js 26.14.0（26系）と pnpm が必要。アプリ・パッケージ・サポートサイトの型チェックはTypeScript 7.0.2、翻訳のソース検査は `oxc-parser` を使う。PostgreSQL のテストはローカルの `initdb` を使い、無ければ飛ばす。テストは実装の隣(`*.test.ts`)に置く。画面全体の E2E は `apps/kumibase/e2e`。各テストが一時 DB と Node サーバーを作成・破棄する。重要操作の反復は `pnpm --filter @kumibase/app test:e2e --grep @critical --repeat-each=5`。

Nodeの版は `.node-version`、pnpmの実行用Nodeは `package.json` の `devEngines.runtime` で26.14.0に固定する。`pnpm install` が指定のNodeを用意し、`pnpm exec node --version` で実行版を確認できる。CIも `.node-version` を参照する。Node 26用DockerイメージではCorepackに依存せず、指定版のpnpmをインストールする。

Huskyの `pre-commit` フックで作業ツリー全体に対して `pnpm lint`、`pnpm typecheck` を順に実行し、失敗した場合はコミットを中止する。

コミットメッセージは [Conventional Commits](https://www.conventionalcommits.org/ja/v1.0.0/) に従い、`feat(attendance): 打刻の確認画面を追加`、`fix(i18n): localize audit records` のように書く。scope（括弧内）は省略できる。`pnpm install` のprepare処理でHuskyのフックを設定し、`commit-msg` フックでcommitlintを実行する。既存インストールの再利用等でprepare処理が省略された場合は、`pnpm prepare` を実行する。CI・本番用インストール・Git管理外のソースではフック設定を省略する。GitHub Actionsではpushの最新コミットとPR内の全コミットを検査する。直近のコミットは `pnpm commitlint --last --verbose` でも確認できる。

## ドキュメント

画面・警告・エラーは日本語と英語に対応し、ログイン後はサイドバーのアカウント名 →「マイページ」→「表示言語」で切り替える。ログイン前は各画面の「表示言語」を使用する。ブラウザーに選択を保存する。日本時間・法令計算・入力内容・確定版CSVの契約は言語で変更しない。[表示言語の説明](apps/support/docs/ja/guide/language.md)も参照。

サポートサイトは `apps/support/docs/ja` と `apps/support/docs/en` に同じ構成で配置する。公開URLは日本語が従来の `/`、英語が `/en/`。英語版にも機能・操作・法的根拠へのリンクを含む。[英語ガイド](apps/support/docs/en/index.md)。

専門家による解釈確認、会社規程との照合、本番メール・本番D1復元・実給与ソフトでの検証は未完了で、P0/P1すべての解消や正式運用の認定を表すものではない。


## ライセンス

[Apache-2.0](LICENSE)


個別の申出制限・産休期間と出生日変更は[個別就業制限・産休条件](apps/support/docs/ja/guide/work-protection.md)を参照。DBスキーマ17が必要で、更新後は事業場の対応範囲を版2の内容で再確認する。
