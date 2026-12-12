# KumiBase 形式検証PoC

開発・CI専用の外部検証器です。TypeScriptの実装・API・本番の依存関係は維持します。合成データで月60時間超の算術（LL-7.1）と、施行日・対象事業場による改正選択（LL-7.2 / LL-10.6等）を検査します。

**Leanで証明するのは形式化した性質と判定器の等価性です。TypeScriptの全入力に対する正しさや、法令適合性全体を証明するものではありません。**

- [現行調査・方式比較・優先順位・ロードマップ](../docs/reviews/formal-verification/report.md)
- [設計・入出力契約・保証境界](../docs/reviews/formal-verification/architecture.md)
- [根拠・仕様ID・定理・テストの対応](../docs/reviews/formal-verification/traceability.md)
- [採用判断のADR](../docs/adr/lean4-verification-poc.md)
- [実測した検証結果](../docs/reviews/formal-verification/verification.md)

## 準備

Node / pnpmはルートの `.node-version` / `package.json` に固定されています。初回は [Lean公式の導入案内](https://lean-lang.org/install/)からelanを導入し、`~/.elan/bin` にPATHを通してください。CIはelan v4.5.0のアーカイブをSHA-256で確認して導入します。

```sh
export PATH="$HOME/.elan/bin:$PATH"
pnpm install --frozen-lockfile
cd formal-verification
elan toolchain install leanprover/lean4:v4.36.0
lake build
cd ..
pnpm formal:verify
pnpm exec tsc -p formal-verification/tsconfig.json --noEmit
```

macOS / Linuxのネイティブコンパイラも必要です（macOSはCommand Line Tools、Ubuntuはbuild-essential）。Lean 4.36.0を `lean-toolchain` に固定し、Mathlib等の追加Leanライブラリには依存しません。初回のツールチェーン取得は大きいため、通常の `pnpm check` から分離しています。ダウンロード失敗・Lean不在・証明失敗をスキップしません。

`pnpm formal:verify` は省略手段のソース検査 → `lake build` → 全プロジェクト定理の推移的公理依存の検査 → 境界値・PBT・誤実装検出・不正JSON検査を実行します。Leanカーネルの標準的な論理基盤 `propext` / `Classical.choice` / `Quot.sound` のみを依存許可し、独自の未検証公理を認めません。`Audit.lean` は必須の定理が存在することも検査します。ソース検査はコメント中の禁止語にも厳格です。

## 再現と反例

fast-check 4.11.0を開発依存に固定し、既定seedは20261212、3つのpropertyをそれぞれ150例実行します。境界値と誤実装の確認は常に実行します。

```sh
# 例数を増やす（CIは150以上を要求）
FORMAL_SEED=20261212 FORMAL_RUNS=1000 pnpm formal:verify
# 失敗出力のseed/pathをそのpropertyへ戻す。pathは実際の失敗出力を転記する
FORMAL_PROPERTY=engine FORMAL_SEED=20261212 FORMAL_PATH='<失敗出力のpath>' pnpm formal:verify
```

property名は `law` / `increment` / `engine`。失敗時に入力・仕様ID・実際の出力・期待値、fast-checkのseed・縮小済み反例・pathが出ます。例数0、未知のproperty、不正なseedは拒否します。CIはproperty選択・pathによる部分実行を拒否します。

単体の判定器も実行できます。1行1件のJSONを受け取り、各行に結果を返します。

```sh
printf '%s\n' '{"id":"one-second","kind":"increment","threshold":216000,"before":216000,"today":1,"result":1}' \
  | formal-verification/.lake/build/bin/kumibase-check
```

全件適合なら終了コード0、不適合・入力不正なら1。空入力・空白行・壊れたJSONも不正です。各subprocessは時間・出力サイズ制限付きで、行の欠落も失敗になります。

## CIと保守

`.github/workflows/formal-verification.yaml` に独立ジョブを追加しています。関連パッケージ、形式仕様、依存・Node・CI設定等の変更と手動実行を対象に、最大15分、LeanとLakeのキャッシュ付きで実行します。証明・PBTに加え、関連する既存テストも実行します。GitHubでの実行・ブランチ保護の必須条件化は別段階です。

本番へLeanをインストールせず、アプリから検証器を呼びません。Dockerのビルドコンテキストからもこのディレクトリを除外します。`.lake/` はコミットしません。法令変更と実装変更の保守ルールは [AGENTS.md](AGENTS.md) を参照してください。
