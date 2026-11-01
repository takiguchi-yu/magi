# MAGI

議案を 3 つのユニットに採点させ、可決か否決かを言い切る CLI です。個人開発の技術・プロダクトの判断に使います。

| ユニット | 採点する価値軸 |
| --- | --- |
| LOGIC（MELCHIOR-1） | 工数・費用・計算資源に対する成果、性能 |
| GUARDIAN（BALTHASAR-2） | 障害・データ消失・セキュリティ、撤退のしやすさ、負債・保守のしやすさ、開発者の心身の消耗 |
| VISIONARY（CASPER-3） | 開発者の熱量・探究心、利用者の体験、独自性、停滞の打破 |

各ユニットは、自分の価値軸が現状維持と比べてどれだけ良くなるかを −5〜+5 で採点します。採点が閾値（初期値 +1）以上なら賛成で、決議は過半数（`--unanimous` なら全会一致）で決まります。用語は [GLOSSARY.md](GLOSSARY.md)、この仕組みにした理由は [ADR 0001](docs/adr/0001-score-own-axis-and-threshold-in-code.md) にあります。

## 議案に書いてはいけないもの

MAGI は Gemini API の無料枠を使います。無料枠では、送った議案が Google の製品改善に使われ、人のレビュアーが読むことがあります（[Gemini API 追加利用規約](https://ai.google.dev/gemini-api/terms)）。

- 個人情報・機密・固有名・金額・社名は書かない
- 「個人アプリの通知処理をキューに置き換える」程度の粒度で書く

## 準備

Node.js 24.2.0 以上が要ります（`.ts` の直接実行と `import.meta.main` を使うため）。

1. [Google AI Studio](https://aistudio.google.com/) で API キーを発行する
2. 環境変数 `GEMINI_API_KEY` に設定する
3. 依存を入れる: `npm install`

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
| `npm run smoke` | 動作確認。`eval/cases/smoke.json` の 5 件を 5 回ずつ採決し、予想の符号どおりかを数える。API は少なくとも 75 回呼ぶ（429 の再送と不正な出力の取り直しで増える）。終了コードは 0 が合格、1 が不合格、2 が実行失敗あり |

較正用の議案（`eval/cases/calibration.json`）は実際の判断を含むので、git に入れません。
