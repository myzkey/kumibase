# PoC検証記録

実行日：2026-12-12（日本時間）。調査開始コミット：`9c64a2224a3fee35e2084e9e8d668ecaf232202c`。既存の未コミット変更を保持した作業ツリーで実行した。合成入力のみで、稼働サービスや実従業員情報は使っていない。

## 実行環境

- macOS arm64、Node 26.14.0、pnpm 12.5.1、Lean 4.36.0、fast-check 4.11.0。
- Lean追加ライブラリなし。`lake-manifest.json`の依存配列は空。
- elanでの取得が途中でタイムアウトしたため、公式リリースの同版アーカイブを再開取得し、展開した公式配布物をローカルelanへlinkして実行した。ソースから独自変更したLeanではない。通常の再現手順はREADMEのelan toolchain installを使用する。
- GitHub ActionsのUbuntuでの実測、初回ツールチェーン取得込みのcold時間は未計測。

## 証明・PBT・誤実装の検査

```sh
export PATH="$HOME/.elan/bin:$PATH"
pnpm formal:verify
```

最終実行は `CI=true` で成功。ビルド・公理依存検査・PBT・固定例を含め16,123ms。ツールチェーン取得を除き、既存のLakeビルド成果物を再利用したwarm環境の測定値。初回取得込みのcold時間との比較は未実施。

```text
PASS: audited 48 project theorems; only standard logical foundations
PBT law: seed=20261212, runs=150
PBT increment: seed=20261212, runs=150
PBT engine: seed=20261212, runs=150
PBT mutant rejected and minimized: seed=20261212, path=0:0, days=[216000,1]
PASS: 2412 checker cases; 8/8 mutants rejected; seed=20261212; 16123ms (build included)
```

15の明示的な業務定理と、Leanが生成した補助定理を含む48件を検査した。省略や独自の未検証公理は許可しない。`checkIncrement_iff` / `checkTotal_iff` / `checkSelection_iff` / `checkPremium_iff`は双方向の等価性。`telescoping`は任意の有限日列に関する証明。存在定理と、60h超の正の出力例で空虚な成功を避けている。

2,412件はPBTの生成件数ではなく、生成した勤務列の各prefix等を展開したJSONLの照合と入力拒否の総数。3つのpropertyは各150例である。誤実装の反例縮小では、別途意図した失敗を捕捉して1秒超過まで縮小した。壊れたJSON、空入力、空白行の直接プロセス確認も行った。

| 意図した誤り | 結果 |
| --- | --- |
| 飽和クランプ忘れで負数 | 入力不正として拒否 |
| 60hちょうどを超過に含める | 拒否 |
| 毎日しきい値をresetする実装 | 拒否。PBTでも検出し、[216000,1]へ縮小 |
| 前日の超過を引かず累積を当日増分へ加算 | 拒否 |
| SMEへ2023施行前から適用 | 拒否 |
| 2010大企業改正をSMEにも選択 | 拒否 |
| 2019同日改正を一件落とす | 拒否 |
| 実エンジンの正の結果を1秒増やす | 拒否 |

これらは独立したtest doubleと出力改変であり、本番ソース全体に対するmutation testingの網羅率ではない。

固定例には0、60h−1秒、60h、60h＋1秒、空の日列、2^53−1、safe範囲を超える中間合計、2010/2019/2020/2023の施行日前と当日、SME/非SME・特例profile、閏日と不正日付を含む。勤務列では2010・2023跨月、閏日、年跨ぎと休日を含む。全入力・全制度を網羅したという意味ではない。

## 既存検証との共存

```sh
pnpm exec tsc -p formal-verification/tsconfig.json --noEmit
pnpm exec oxlint --type-aware --deny-warnings formal-verification/scripts/verify.ts
pnpm lint:unused
pnpm exec vitest run packages/attendance-engine packages/attendance-compliance \
  packages/attendance-leave packages/attendance-domain packages/attendance-application \
  packages/jp packages/datetime --reporter=dot
```

専用型検査・lint・Knipは成功。重点対象の既存テストは63ファイル・464件成功、3.17秒。

`pnpm check`全体も成功。i18n・祝日原本整合・API生成物・全体型検査・lint/Knip・整形・日英サポートサイトの型/ビルド・テストを通過した。SQLite/PostgreSQL/D1を含み、151ファイル、1,914件成功・8件条件付きskip、テスト部分336.41秒。

8件は既存の `db-sqlite/src/{business,sqlite}.test.ts` で各2件、`poc-auth/src/app.test.ts` で4件。DB種別による既存の条件付き検査であり、新規形式検証のスキップはない。最初の全体実行ではLake生成manifestの整形差分を検出し、既存formatterで整形して再実行した。既存コードのエラーとしては扱わない。

専用workflowはYAMLの構文解析も成功した。法令対応表等のローカル文書リンクと `git diff --check` も確認した。

## PRブランチでの再確認

最新のorigin/main（同じ9c64a222）から別worktreeへPoCだけを切り出し、既存のログ関連変更を含めず再検証した。

- `CI=true pnpm formal:verify`：成功。2,412件、8/8誤実装拒否。Lakeキャッシュをコピーせずビルドし32,108ms（ツールチェーンは導入済み）。
- 専用TypeScript型検査：成功。
- 重点7パッケージ：63ファイル・464件成功、4.50秒。
- `pnpm format:check`：成功。

## 保証と未検証部分

数学的な証明、判定器の等価性、有限入力でのTSの検査を区別する。詳細は[設計](architecture.md)の保証表を参照。

- 2023施行跨月の法令解釈は未確定。現行の参考計算・要レビュー警告を保持し、自動締めを許可する変更はない。
- アプリ・API・DB実装に今回の機能変更はない。ブラウザE2Eは今回未実行。
- 本記録はローカル検証の結果。GitHub Actionsの結果はPRのChecksで別途確認する。ブランチ保護の変更は行っていない。
- 専門家による法令レビュー、全業種/制度、入力の真実性、給与金額等はこのPoCの保証外。
