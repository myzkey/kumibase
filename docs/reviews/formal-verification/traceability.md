# 法令根拠・形式仕様・実装・検証の対応

確認日：2026-12-12。既存LL契約と改正IDを再利用する。これは技術検証の対応表であり、専門家による法令解釈レビュー済みという意味ではない。合意の必要な解釈をPoCの実装だけで確定しない。

## 主対象

| 既存仕様ID | 根拠・条文/資料URL | 施行・適用/対象外・未確定事項 | TypeScript | Lean（名前空間内） | テスト・結果 |
| --- | --- | --- | --- | --- | --- |
| LL-7.1 | [労基法37条1項ただし書](https://www.mhlw.go.jp/web/t_doc?dataId=73022000&dataType=0)、[基発第0529001号・第2の1(2)〜(4)、印刷3〜5頁](https://www.mhlw.go.jp/topics/2008/12/dl/tp1216-1j.pdf) | 1月の法定時間外60hを超えた部分。法定休日はこの時間外に加えず、所定休日は法定分類に従う。賃金率・金額・代替休暇は対象外。累計期間の起算を固定し、しきい値の途中変更は対象外 | `attendance-engine/src/index.ts`の非flexの`premiumEligibleOvertime`と`over60` | `Overtime.ExcessSpec`、`excess_iff`、`excess_exists`、`excess_bounded`、`IncrementSpec`、`increment_iff`、`checkIncrement_iff`、`increment_bounded`、`telescoping`、`checkTotal_iff` | `scripts/verify.ts`の境界、increment/engine PBT、60h超の固定例・誤実装。既存`independent-audit.test.ts`等。成功の詳細は[検証記録](verification.md) |
| LL-7.2 | 平成20年法律89号・平成30年法律71号、[厚労省・2023年4月の制度変更](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000198659_00015.html)、上記2009年通達 | 大企業2010-04-01、中小2023-04-01。SME認定は入力前提。特別な制度/業種の包括的認定は対象外。2023跨月の累計開始解釈は未確定のまま | `jp/src/{versions,resolve,providers}.ts` | `LawVersion.PremiumSpec`、`premiumEnabled`、`checkPremium_iff` | law PBT、各施行日前/当日、engine跨月、早期適用の誤り。`providers.ts`の要レビュー警告を保持 |
| LL-10.6 | 労基法36条4〜6項・平成30年法律71号附則、[厚労省・上限規制](https://hatarakikatakaikaku.mhlw.go.jp/overtime.html) | 大企業2019-04-01、中小2020-04-01。日別の改正選択のみ。実際の36協定起算・経過措置・適用猶予業種・会社限度は別判定 | `jp/src/resolve.ts`、`versions.ts` | 下記選択機構。36協定判定そのものは未証明 | law PBT・施行境界、既存`jp/src/resolve.test.ts`。法定上限と会社条件は引き続きcomplianceの既存テスト |
| 改正IDによる選択機構（製品仕様） | 根拠は各改正の行。法令の本文そのものが配列filterや後勝ちmergeを指定するという意味ではない | 施行日以下かつscope一致をすべて入力順で選ぶ。将来**追記**は過去の選択を保存。過去訂正や同fieldの競合patchは別レビュー | `jp/src/resolve.ts: amendmentsInForce` | `LawVersion.Applicable`、`applicable_iff`、`selected_iff`、`no_early_application`、`future_preserves`、`same_day_keeps_both`、`checkSelection_iff` | law PBT、同日脱落/profile無視の誤り。future定理は任意のモデル改正への証明であり、TSの任意patch適用の証明ではない |

## 独立milestoneの根拠と既存仕様ID

実装は `formal-verification/KumiBase/LawVersion.lean` の`milestones`。TS側と同じIDは対応のためで、日付と対象は根拠から別に記述した。変更時はこの表・TS法令データ・Leanデータを別々に照合する。判定器が比較するのは**選択されたID列**であり、以下の全制度の計算を証明したわけではない。

| 既存改正ID | 施行日 | 適用scope / 対象外 | 根拠・既存ID |
| --- | --- | --- | --- |
| 2010-overtime-premium-large | 2010-04-01 | 非SME / 当時のSMEを除く | 上記2009年通達、平成20年法律89号、LL-7.2 |
| 2010-hourly-leave | 2010-04-01 | 全profile（実利用には労使協定等が別途必要） | 労基法39条4項、平成20年法律89号。[大阪労働局の年休説明](https://jsite.mhlw.go.jp/osaka-roudoukyoku/hourei_seido_tetsuzuki/roudoukijun_keiyaku/hourei_seido/jikan2/kyuka.html)。LL-9.8 |
| 2019-workstyle-large | 2019-04-01 | 非SME / SMEを除く。協定経過措置は別 | 労基法36条、平成30年法律71号、[上限規制説明](https://hatarakikatakaikaku.mhlw.go.jp/overtime.html)。LL-10.6 |
| 2019-flex-and-leave | 2019-04-01 | 全profile（個人の取得義務やflex適用は別条件） | 労基法32条の3・39条7項、平成30年法律71号。[フレックス手引き](https://www.mhlw.go.jp/content/001140964.pdf)、[年5日取得の資料](https://www.mhlw.go.jp/content/001140963.pdf)。LL-6.6 / LL-9.9 |
| 2020-workstyle-sme | 2020-04-01 | SME / 非SMEは2019の改正による。協定経過措置は別 | 平成30年法律71号附則3条、[上限規制説明](https://hatarakikatakaikaku.mhlw.go.jp/overtime.html)。LL-10.6 |
| 2020-record-retention | 2020-04-01 | 全profile。具体的な保存起算・対象資料は別 | 労基法109条・附則143条1項、令和2年法律13号、[厚労省の保存期間Q&A](https://www.startup-roudou.mhlw.go.jp/qa/zigyonushi/syuugyoukisoku/q6.html)。既存改正IDを仕様の識別子として使う。5年/当分3年の値や保存削除は証明対象外 |
| 2023-overtime-premium-sme | 2023-04-01 | SME / 非SMEは2010の改正による | 労基法37条1項ただし書、平成30年法律71号、[2023年4月制度変更](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000198659_00015.html)。LL-7.2 |

`specialMeasureWorkplace`は週40/44時間の規則に影響するが、この7件の改正のscopeには影響しない。PBTでは両値を検査する。SMEかどうかの法的認定自体は検証入力として扱う。

## 未解決事項と別管理

- **2023施行跨月：既知の解釈未確定。** 2010通達の文言を2023に当然に類推しない。参考値の算術と警告は検査するが、法的な累計開始の合意・専門家レビューは未了。既存の自動締め停止を維持する。新しく見つけた実装不具合とは区別する。
- **同日競合patch：仕様上の将来リスク。** 現状は順序通りの後勝ちで、PoCは両IDの保持だけを保証する。新たに同fieldを変更する改正を入れるときは優先順位と不変条件を人が決める。
- **過去訂正：** 将来改正追加と異なり、過去結果を変え得る。訂正理由・対象期間・確定スナップショット・再計算手順のレビューが必要。
- **独立性の限界：** 自然言語からLeanへの形式化は人/AIの誤読を排除しない。今回、専門家による法解釈の承認は得ていない。根拠表・定理の文意・非自明な境界テストを併せてレビューする。

今回、既存の本番実装に対する新規不具合の修正・法令値の変更は行っていない。検証中の新規基盤の実装誤りは検証基盤内で修正し、既存コードの問題として報告しない。
