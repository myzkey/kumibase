# 検証基盤の設計と保証境界

状態：開発・CI専用のPoC。対象コミット・採用理由は [調査報告](report.md)、法令根拠は [対応表](traceability.md) に記録する。

## 配置と依存方向

`formal-verification/` はpnpm workspaceの本番パッケージにしない。Leanのツールチェーン・ソース・CLI・検証専用TSスクリプト・専用tsconfigを置く。devDependencyのfast-checkはルートで固定し、既存Knipがルートの `formal:verify` scriptから入口を認識する。アプリ/ドメイン/DBからこのディレクトリへの依存はない。Docker contextからも除外する。

```mermaid
flowchart LR
  A[公的資料・合意済み業務仕様] --> B[Leanの関係仕様]
  B --> C[業務定理・判定器との等価性証明]
  C --> D[JSONL判定バイナリ]
  E[fast-checkの合成入力] --> F[既存TypeScript実装]
  E --> G[検証用adapter]
  F --> G
  G --> D
  D --> H[仕様ID・期待値・反例]
```

1. 法令・会社規程・製品仕様の意味を人が確認する。
2. Leanでは関係仕様と定理を記述する。対象がない/成立不能な仕様にしないため存在定理と正の出力を持つテストを用意する。
3. 実行できるBool判定器を別定義し、`true ↔ Spec`を証明する。
4. 本番と同じTS関数を合成入力で動かし、入力と出力を判定器へ送る。
5. 結果と反例を保存・レビューする。今回の実測記録は `verification.md`、通常の実行は標準出力に出す。

API経由の呼出しに拡張せず、純粋な計算と法域providerの境界で止める。SQLite/PostgreSQL/D1の抽象化やトランザクションに変更はない。

## モデルの独立性

`Overtime.ExcessSpec t n r`は、`n ≤ t ∧ r = 0` または `t < n ∧ r + t = n`。TypeScriptの `Math.max` やLeanの減算で仕様自体を定義しない。判定器側の `excess n = n - t`、前後差分との同値性を証明する。

`IncrementSpec`は前後の結果がそれぞれ関係仕様を満たし、その差が当日の結果になることを表す。`increment_bounded`と`telescoping`は、しきい値0・未到達・到達済み、0量、空列も除外せず証明する。Natは非負を型で表すが、TSの負数を黙ってNatへ丸めない。

法令選択の`Applicable`は「施行日が対象日以下かつscopeに該当」。Bool式を独立定義し同値性を証明する。`selected_iff`で混入・脱落の条件、`future_preserves`で将来の追記が過去の選択を変えないこと、`same_day_keeps_both`で同日複数件の保持を証明する。同一fieldのpatch競合・deepMerge・会社属性の真実性は扱わない。

7件の`milestones`は根拠資料に対応した独立fixture。現行TS配列を直接読み生成すると日付やscopeの誤りも共有するため、PoCでは重複を明示して別にレビューする。将来、法令値・データ構造だけを共通のレビュー済み資料から生成することは可能だが、仕様・検証性質までTS式から生成しない。

## 入出力契約 v1

UTF-8 JSON Lines。以下は検証専用の契約であり、既存HTTP APIに追加しない。`id`と`kind`は文字列、量は整数秒。必須fieldの欠落・型違い・未知kindは失敗。追加fieldは無視する。

| kind | 入力 | 証明済み判定の対象 |
| --- | --- | --- |
| increment | `threshold`, `before`, `today`, `result` | `checkIncrement_iff`により当日増分の関係仕様と同値 |
| total | `threshold`, `days: number[]`, `result` | `checkTotal_iff`により日列の合計に対する超過量と同値 |
| law | `date: YYYYMMDD整数`, `sme: boolean`, `ids: string[]`, `enabled: boolean` | 改正ID列の順序と日別月60h適用。`checkSelection_iff` / `checkPremium_iff`を組み合わせる |

量の全field・配列要素・中間合計は0〜2^53−1。Leanでは任意精度Natで正確に合計し、JavaScript範囲超過を拒否する。TSのsafe integerを超える範囲まで同じ挙動だとは主張しない。端数・NaN・Infinity・負数を受け付けず、Natの切詰め減算とTSの符号付き演算を区別する。しきい値は汎用算術テストでは可変、実エンジンの照合では60×3600＝216000秒に固定する。

日付キーは順序比較のための民用日付で、UTC秒やJSTの真夜中と混同しない。TS adapterは`parseLocalDate`、Lean輸送部も月日・閏年を検査する。`lawRulesOn`に合わせ2001-04-01〜9999-12-31に限定する。暦変換の実装自体は証明対象外。エンジン入力のJST固定offsetと既存datetimeの整数秒契約を使う。

応答は `id`, `specId`, `ok`, `expected`, `input`。入力不正の場合は `ok:false`, `error`。適合なら全行を返して終了0、一件でも不適合・不正なら1。adapterは終了状態、応答行数、id、okを検査する。プロセスのクラッシュ、応答欠落を適合扱いにしない。1プロセスに同一ケースの複数prefixをまとめ、PBTの縮小時も同じ判定器を呼ぶ。

## 実装連携と検査の内訳

- `law` property：2002〜2100年の生成日とSME/特例profileについて、実際の`amendmentsInForce`のID列と`lawRulesOn`のenabledを独立milestoneと比較。各施行日前後・最古日・最終日・閏日も固定例で検査する。
- `increment` property：JSの飽和差分とLeanの算術意味論の整合を検査する。これ単独で内部のTSエンジンを検証したとは扱わない。
- `engine` property：既存`calculate`を同じ打刻集合の各prefix期間で呼ぶ。実際に返った日別時間外を日付に応じて対象列にし、月60hの累積と前prefixとの差を判定器へ渡す。SME/特例、法定休日曜日、0〜86399秒勤務、1〜31日、2010/2023の跨月、閏日・年跨ぎを含む。日別時間外そのものの正しさはこの判定器の前提であり、今回の形式証明の対象外。
- 60hを実際に超える固定勤務列を必ず検査し、0出力だけで成功しないようにする。2023跨月では参考計算と警告の保持を検査する。
- 意図的誤実装のtest doubleは、クランプ忘れ、60hを含む誤境界、日毎reset、累積の二重計上、施行前適用、profile無視、同日改正脱落を作る。実エンジンの正の出力を1秒改変する例も拒否する。さらに日毎resetの反例をfast-checkで生成・1秒へ縮小する。これらは本番ソース全体のmutation scoreではない。

## 保証できること・できないこと

| 層 | 今回の保証 | 限界 |
| --- | --- | --- |
| Lean関係仕様 | 全Natに対する超過量の存在、有界性、増分の有界性、任意有限列の累積一致。全抽象日付/改正に対する選択定理 | 法的意味付けは人の解釈。しきい値は一つの累計内で一定 |
| Bool判定 | 仕様との双方向等価性。独自公理に依存しないことを機械検査 | カーネル・標準論理基盤・コンパイラ・ネイティブ実行環境を信頼する |
| JSON輸送 | 不正値、safe integer、カレンダー、行数/id等をコードと固定例で検査 | パーサ・シリアライズ・adapterの正しさ全体は未証明 |
| TypeScript | 実際に生成/固定検査した入力で形式仕様と一致 | サンプルしていない全入力・全制度に対する証明ではない |
| 法令適合 | 根拠とID、適用前提を追跡可能にする | 専門家による法令解釈・実際のSME/協定/就業実態の確認が必要 |
| システム全体 | 既存テストとの共存を確認 | 入力の真実性、認可、DB整合性、競合、ネットワーク、給与金額、未対応業種・制度・休日/深夜の全分類は別検証 |

特に`law`のmilestone選択は、法令改正の内容の完全性、全業種、会社協定の有効性を表さない。自然言語と形式仕様のギャップは、対応表・人間のレビュー・非自明な反例で管理する。
