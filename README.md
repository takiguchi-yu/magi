# MAGI

![MAGI の画面。議案「週 1 回の在宅勤務を週 3 回に増やす」に、BALTHASAR-2 と MELCHIOR-1 が承認、CASPER-3 が否定して、可決した例](docs/images/magi-screen.png)

迷っている判断を 1 文で渡すと、3 つの視点から採点して「可決」か「否決」かを言い切る道具です。CLI とブラウザの画面から使え、技術の選定から仕事・暮らしの判断まで扱えます。

| 視点 | 見るもの |
| --- | --- |
| MELCHIOR-1（LOGIC） | かけた費用・時間・労力に見合う成果、効率 |
| BALTHASAR-2（GUARDIAN） | 失敗や損失の危険、後戻りのしやすさ、長く続く負担、心身の消耗 |
| CASPER-3（VISIONARY） | 熱量・好奇心、体験の良さ、独自性、停滞を破れるか |

## 準備

Node.js 24.2.0 以上と pnpm が必要です。asdf を使っているなら、`asdf plugin add nodejs`・`asdf plugin add pnpm` のあと `asdf install` で `.tool-versions` の版が入ります。

1. [Google AI Studio](https://aistudio.google.com/) で Gemini の API キーを発行する
2. `.env.example` を `.env` にコピーし、`GEMINI_API_KEY=` の後ろにキーを書く（`.env` は git に入りません）
3. `pnpm install`

## 使い方

```sh
pnpm magi "毎朝 30 分のランニングを習慣にする"
```

| オプション | 動き |
| --- | --- |
| `--unanimous` | 3 つとも賛成のときだけ可決にする（既定は 2 つ以上で可決） |
| `--json` | 結果を JSON で出す |

初めて実行したときは注意を表示するだけで、議案は送りません。もう一度実行してください。

画面で使うときは `pnpm dev` を実行し、http://localhost:3000 を開きます。手元だけで使ってください（API に認証も回数の上限も無いため）。

## 議案の書き方

- 「今の状態を変えて、1 つのことをするか」を 1 文で書く（例:「週 1 回の在宅勤務を週 3 回に増やす」）
- 「A か B か」で迷っているときは、第一候補を「A にする」の形で書く
- 個人情報・機密・固有名・金額・社名は書かない。議案は Gemini API に送られ、無料枠では Google の製品改善に使われ、人が読むこともあります（[利用規約](https://ai.google.dev/gemini-api/terms)）。有料で使う場合も同じように書いてください

## うまく動かないとき

- 無料枠は 1 日の回数に上限があります（1 回の採決で少なくとも 3 回使う）。上限に達すると別のモデルに切り替わり、使ったモデルは結果に表示されます
- シェルに `GEMINI_API_KEY` が設定されていると、`.env` より優先されます。`.env` のキーを使うなら `unset GEMINI_API_KEY` してください

個人が作った非公式のファン作品です。株式会社カラーおよび『エヴァンゲリオン』シリーズの権利者とは関係ありません。名前と、3 つの立場の判定から決める構図は、『新世紀エヴァンゲリオン』の MAGI System から取っています。考え方は [docs/concept.md](docs/concept.md) にあります。

開発する人は [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。
