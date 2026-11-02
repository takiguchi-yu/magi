# MAGI

議案を 3 つのユニットに採点させ、可決か否決かを言い切る CLI です。技術の選定から仕事・暮らしの判断まで、領域を問わず使えます。

| ユニット | 採点する価値軸 |
| --- | --- |
| LOGIC（MELCHIOR-1） | 費用・時間・労力に対する成果、行動の直接の結果としての効率・性能 |
| GUARDIAN（BALTHASAR-2） | 失敗・損失・危険、やり直しや撤退のしやすさ、長く続く負担（維持・手入れ・後始末）、当事者の心身の消耗 |
| VISIONARY（CASPER-3） | 当事者の熱量・好奇心、影響を受ける人の体験、独自性、停滞の打破 |

各ユニットは、自分の価値軸が現状維持と比べてどれだけ良くなるかを −5〜+5 で採点します。採点には Gemini を使い、`gemini-3.8-flash` が 1 日の上限に達したら `gemini-3.7-flash`、`gemini-3.6-flash` の順に切り替えます。どのモデルが採点したかは結果に表示されます。採点が閾値（初期値 +1）以上なら賛成で、決議は過半数（`--unanimous` なら全会一致）で決まります。用語は [GLOSSARY.md](GLOSSARY.md)、この仕組みにした理由は [ADR 0001](docs/adr/0001-score-own-axis-and-threshold-in-code.md) にあります。

## 議案に書いてはいけないもの

MAGI は議案を Gemini API に送ります。無料枠では、送った議案が Google の製品改善に使われ、人のレビュアーが読むことがあります（[Gemini API 追加利用規約](https://ai.google.dev/gemini-api/terms)）。有料（請求設定あり）で使う場合も、同じ書き方を続けてください。

無料枠の上限はモデルごとに 1 日 20 リクエストです（2026-11-02 の 429 の本文で確認）。動作確認は 1 回で 60 リクエスト以上呼ぶので、無料枠では 1 日で終わりません。`gemini-3.7-flash` は[料金ページ](https://ai.google.dev/gemini-api/docs/pricing)の無料枠の一覧に載っていません。

- 個人情報・機密・固有名・金額・社名は書かない
- 「個人アプリの通知処理をキューに置き換える」「週 1 回の在宅勤務を週 3 回に増やす」程度の粒度で書く

## 準備

Node.js 24.2.0 以上が要ります（`.ts` の直接実行と `import.meta.main` を使うため）。

1. [Google AI Studio](https://aistudio.google.com/) で API キーを発行する
2. `.env.example` を `.env` にコピーし、`GEMINI_API_KEY=` の後ろにキーを書く（`.env` は git に入らない）
3. 依存を入れる: `npm install`

`.env` はリポジトリ直下のものを、実行したディレクトリによらず読み込みます。同じ名前の環境変数がシェルに設定されていれば、空の値でもそちらを優先します。`.env` のキーを使うなら、シェルで `unset GEMINI_API_KEY` してください。

## 使い方

```sh
node src/cli.ts "自作のリアルタイム通信処理を、マネージドの配信基盤に置き換える"
node src/cli.ts --json "…"        # 決議を JSON だけで標準出力に出す
node src/cli.ts --unanimous "…"   # 全会一致で採決する
```

初めて実行したときは、上の注意を表示するだけで議案は送りません。注意を確認してから、もう一度実行してください。

`npm run magi -- …` でも動きますが、npm が標準出力の先頭に実行行を足すので、`--json` の出力を他のコマンドに渡すときは `node src/cli.ts` を使ってください。

議案は「現状を変えて 1 つの行動を実行するか否か」の 1 文で書きます。「A か B か」で迷っているときは、第一候補を「A を採用する」の形に言い換えて提訴します。

## 開発

| コマンド | 内容 |
| --- | --- |
| `npm test` | 単体テスト（API を呼ばない） |
| `npm run typecheck` | 型検査 |
| `npm run lint` | Oxlint（型情報を使うルールを含む）。警告も失敗として扱う。`npm run lint:fix` で自動修正 |
| `npm run format` | Oxfmt で整形する。`npm run format:check` は確認だけ。Markdown は整形しない（表の列幅がそろえられて差分が読めなくなるため） |
| `npm run calibrate` | 較正。`eval/cases/calibration.json` の議案を 1 回ずつ採決し、ユニットごとの賛成率・予想との一致（κ）・ユニット間の相関・付帯条件の割合を出して、閾値を提案する。閾値は自動では変えない |
| `npm run smoke` | 動作確認。`eval/cases/smoke.json` の 4 件を 5 回ずつ採決し、予想の符号どおりかを数える。API は少なくとも 60 回呼ぶ（429 の再送と不正な出力の取り直しで増える）。終了コードは 0 が合格、1 が不合格、2 が実行失敗あり |

Oxlint・Oxfmt・oxlint-tsgolint は版を固定している（`^` を付けない）。Oxfmt は版ごとに整形の結果が少し変わるため。上げるときは、上げた後に `npm run format` をかけ、整形の差分だけを別のコミットにする。

較正用の議案（`eval/cases/calibration.json`）は実際の判断を含むので、git に入れません。
