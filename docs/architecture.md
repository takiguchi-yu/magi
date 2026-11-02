# 設計

MAGI の構成・型・処理の流れをまとめる。用語は [GLOSSARY.md](../GLOSSARY.md)、戻しにくい判断の理由は [adr/](adr/)、要件（R1〜）は [.scratch/phase1/](../.scratch/phase1/) にある。

## システム構成

```mermaid
graph LR
  U["[1] 利用者"] --> CLI["[2] CLI<br/>src/cli.ts"]
  ENV["[3] .env<br/>src/env.ts"] --> CLI
  CLI --> C["[4] 採決<br/>src/council.ts"]
  C --> S["[5] 採点役<br/>src/llm/gemini.ts"]
  S --> G["[6] Gemini API"]
  C --> J["[7] 判定と決議<br/>src/judge.ts"]
  DEF["[8] ユニットの定義<br/>src/units.ts"] --> C
  DEF --> S
  EV["[9] 評価<br/>src/eval/"] --> C
  EV --> R["[10] eval/results/<br/>採決の記録"]
```

- [1] 利用者は議案を 1 文で CLI に渡す
- [2] CLI は引数を読み、初回は注意を出して止まる。2 回目以降は採決を呼び、決議を表示するか JSON で出す
- [3] `.env` はリポジトリ直下のものを起動時に読む。シェルの環境変数が優先される
- [4] 採決は、3 ユニットの採点を並列に頼み、判定と決議をまとめる。1 ユニットでも失敗したら決議を出さない
- [5] 採点役は、ユニットごとの指示文と議案を Gemini に送り、返ってきた JSON を検査して採点にする
- [6] Gemini API。モデルは `gemini-3.8-flash` → `3.7` → `3.6` の順に使う
- [7] 判定と決議は純粋関数。採点が閾値以上なら賛成、採決規則で可決か否決かを決める
- [8] ユニットの定義（価値軸・閾値・表示名）。採点役の指示文もここから作る
- [9] 評価（動作確認 `smoke` と較正 `calibrate`）は、CLI を通さずに採決を直接呼ぶ
- [10] 評価の実行スクリプトは採決ごとの記録を JSONL に残す。実行のたびに増えるうえ、較正の記録は実際の判断を含みうるので git に入れない

## モジュールの依存

モジュールを 4 つの層に分け、上の層から下の層へだけ import する（値の import で数える。型だけの import は実行時の依存にならないので数えない）。同じ層の中の import は表に書いた。外部 API に触れるのは `llm/gemini` だけ。

```mermaid
graph TD
  E["[1] 入口<br/>cli・eval/smoke・eval/calibrate"] --> X["[2] 外部とのやりとり<br/>llm/gemini・env"]
  E --> C["[3] 採決<br/>council"]
  X --> C
  E --> K["[4] 中核<br/>judge・units・schema・eval/stats"]
  X --> K
  C --> K
```

- [1] 入口は、利用者やスクリプトから呼ばれるモジュール。表示と、採決・採点役の組み立てを受け持つ
- [2] 外部とのやりとりは、Gemini API と `.env` を扱うモジュール。`llm/gemini` は採決の層の `QuotaExhausted` を使う
- [3] 採決は、採点役に採点を頼み、判定と決議をまとめる。採点役の契約（`Scorer` 型・`QuotaExhausted`・`CouncilError`）もここに置く
- [4] 中核は、ほかのどの層にも依存しない純粋な部分。判定と決議、ユニットの定義、共有の型、統計の計算

| モジュール | 層 | 値として import するもの |
| --- | --- | --- |
| `cli` | 入口 | `council`・`env`・`llm/gemini`・`units` |
| `eval/smoke` | 入口 | `council`・`env`・`llm/gemini`・`units` |
| `eval/calibrate` | 入口 | `eval/smoke`・`eval/stats`・`env`・`judge`・`llm/gemini`・`schema`・`units` |
| `llm/gemini` | 外部 | `@google/genai`・`council`・`schema`・`units` |
| `env` | 外部 | なし（Node 標準だけ） |
| `council` | 採決 | `judge` |
| `judge` | 中核 | なし |
| `units` | 中核 | `schema` |
| `schema` | 中核 | なし |
| `eval/stats` | 中核 | なし |

## クラス図

TypeScript の型と関数型を、クラス図の記法で表す。`Scorer` は関数型で、テストでは偽物に差し替える（Strategy を関数として持つ形）。

```mermaid
classDiagram
  class Unit["[1] Unit"] {
    +UnitId id
    +string displayName
    +number threshold
    +string[] concerns
  }
  class UnitReport["[2] UnitReport"] {
    +number score
    +string reasoning
    +string|null condition
    +string model
  }
  class JudgedUnit["[3] JudgedUnit"] {
    +UnitId id
    +number threshold
    +Verdict verdict
  }
  class Resolution["[4] Resolution"] {
    +string proposition
    +VotingRule voting_rule
    +Decision final_decision
    +string[] user_conditions
    +JudgedUnit[] units
  }
  class Scorer["[5] Scorer"] {
    <<function type>>
    +call(unit, proposition) Promise~UnitReport~
  }
  class QuotaExhausted["[6] QuotaExhausted"] {
    +number retryAfterMs
  }
  class CouncilError["[7] CouncilError"] {
    +failures
    +bool quotaExhausted
  }
  class InvalidUnitReport["[8] InvalidUnitReport"] {
    +unknown raw
  }
  UnitReport <|-- JudgedUnit : 判定を足す
  Resolution "1" *-- "3" JudgedUnit : units
  Scorer ..> Unit : 受け取る
  Scorer ..> UnitReport : 返す
  Scorer ..> QuotaExhausted : 上限で投げる
  CouncilError o-- QuotaExhausted : failures に含む
  Error <|-- QuotaExhausted
  Error <|-- CouncilError
  Error <|-- InvalidUnitReport
```

| 型 | 置き場所 | 役目 |
| --- | --- | --- |
| [1] `Unit` | `src/units.ts` | ユニットの定義。閾値は +1 以上の整数で、較正で動かす |
| [2] `UnitReport` | `src/schema.ts` | 採点役の出力。賛否は含まない（ADR 0001）。`model` は採点したモデル名で、採点役が分かる場合だけ入る |
| [3] `JudgedUnit` | `src/schema.ts` | 採点に閾値を当てた判定。反対なら付帯条件は `null` |
| [4] `Resolution` | `src/schema.ts` | 決議。CLI の `--json` はこの形をそのまま出す |
| [5] `Scorer` | `src/council.ts` | 採点役の契約。Gemini の実装は `createGeminiScorer` |
| [6] `QuotaExhausted` | `src/council.ts` | 上限やクレジット切れで、当面は採点できないことの印 |
| [7] `CouncilError` | `src/council.ts` | 採決の失敗。どのユニットが何で失敗したかを持つ |
| [8] `InvalidUnitReport` | `src/schema.ts` | 採点役の出力が −5〜+5 の整数でないなど、形が不正 |

評価で使う型は `src/eval/smoke.ts`（`SmokeCase`・`RunRecord`・`SmokeReport`）と `src/eval/calibrate.ts`（`CalibrationReport`・`UnitMetrics`）にある。

## 採決の流れ

```mermaid
sequenceDiagram
  participant CLI as [1] CLI
  participant C as [2] 採決
  participant S as [3] 採点役
  participant G as [4] Gemini
  participant J as [5] 判定
  CLI->>C: [6] 議案と採決規則
  par 3 ユニットを並列に
    C->>S: [7] ユニットと議案
    S->>G: [8] 指示文と議案
    G-->>S: [9] JSON
    S-->>C: [10] 採点
  end
  C->>J: [11] 採点と閾値
  J-->>C: [12] 判定と決議
  C-->>CLI: [13] 決議
```

- [1] CLI（`src/cli.ts`）。動作確認と較正では、ここが評価の実行スクリプトに替わる
- [2] 採決（`src/council.ts` の `convene`）
- [3] 採点役（`src/llm/gemini.ts`）。3 ユニットぶん並列に呼ばれる
- [4] Gemini API
- [5] 判定（`src/judge.ts`）
- [6] CLI は議案と採決規則（既定は過半数、`--unanimous` で全会一致）を採決に渡す
- [7] 採決は各ユニットの採点役に、そのユニットの定義と議案だけを渡す。ほかのユニットの採点は見せない
- [8] 採点役は、ユニットごとの指示文（担当する関心事と、採点に含めない関心事）と議案を送る
- [9] Gemini は構造化出力で `score`・`reasoning`・`condition` の JSON を返す
- [10] 採点役は JSON を検査して採点にする。出力が不正（空、JSON でない、−5〜+5 の整数でないなど）なら 1 回だけ取り直す
- [11] 採決は、3 つとも採点できたら判定に回す。1 つでも失敗したら `CouncilError` を投げて止まる
- [12] 判定は、採点が閾値以上なら賛成とし、採決規則で可決か否決かを決める。可決なら賛成側の付帯条件を集める
- [13] 決議を CLI に返す

## 採点役の再送とモデルの切り替え

```mermaid
graph TD
  A["[1] モデルを順に選ぶ"] --> B["[2] Gemini を呼ぶ"]
  A -->|全部外れた| Q["[3] QuotaExhausted を投げる"]
  B -->|成功| C["[4] JSON を検査"]
  C -->|正常| OK["[5] 採点を返す"]
  C -->|不正| F["[6] 1 回だけ取り直す"]
  F --> B
  B -->|429・503| D["[7] 待って再送"]
  D --> B
  B -->|60 秒超の待ち・402| X["[8] モデルを外す"]
  X --> A
  B -->|その他のエラー| ERR["[9] エラーを採決に返す"]
  D -->|5 回を超えた| ERR
  F -->|2 回目も不正| ERR
```

- [1] `gemini-3.8-flash` → `gemini-3.7-flash` → `gemini-3.6-flash` の順に、外していないモデルを選ぶ
- [2] 選んだモデルで Gemini を呼ぶ
- [3] すべてのモデルが外れていたら `QuotaExhausted` を投げる。動作確認と較正は、これを受けると残りの採決を中断する
- [4] 成功したら JSON を検査する
- [5] 正常なら、採点したモデル名を付けて採点を返す
- [6] 不正なら、同じモデルで 1 回だけ取り直す
- [7] 429（上限）と 503（混雑）は、応答が示す待ち時間か、倍々に伸ばした待ち時間だけ待って再送する
- [8] 60 秒を超えて待てと言われたとき（1 日の上限など）と、402（クレジット切れ）は、待っても直らないので、そのモデルを外して次のモデルへ移る。外したモデルは、応答が示す待ち時間が過ぎたら戻す。402 のモデルは戻さない
- [9] 次の場合は、モデルを切り替えずにエラーを採決に返す。採決は `CouncilError` で止まる
  - 429・503 で 5 回再送しても通らない
  - 取り直しても不正（`InvalidUnitReport`）
  - それ以外のエラー（500 など）

## 評価の仕組み

| | 動作確認（`npm run smoke`） | 較正（`npm run calibrate`） |
| --- | --- | --- |
| 目的 | 採点の基準に従っているか | 閾値を決める材料を出す |
| 議案 | `eval/cases/smoke.json`（4 件、git 管理） | `eval/cases/calibration.json`（ユーザーが書く、git 管理外） |
| 回し方 | 各議案を 5 回 | 各議案を 1 回 |
| 合格 | 4 回以上が予想どおり | κ 0.4 以上かつ賛成率 30〜70% |
| 出すもの | 一致回数、付帯条件の割合、モデルの内訳 | 賛成率、一致率と κ（今の閾値と、初期閾値 +1 の両方）、閾値の提案、ユニット間の相関、付帯条件の割合、モデルの内訳 |

```mermaid
graph LR
  SC["[1] 議案と予想の符号"] --> RS["[2] runSmoke"]
  RS --> CV["[3] 採決"]
  RS -->|onRun| SH["[4] 実行スクリプト"]
  SH --> LOG["[5] JSONL の記録"]
  RS --> SM["[6] 動作確認の報告"]
  RS --> AN["[7] 較正の集計"]
```

- [1] どちらも、議案と 3 ユニットの予想の符号（`+` は賛成、`-` は反対）を同じ形で書く
- [2] `runSmoke`（`src/eval/smoke.ts`）が議案を順に採決する。上限で採点できなくなったら残りを中断する
- [3] 採決は CLI と同じ `convene` を使う
- [4] `runSmoke` は採決ごとの記録を `onRun` で呼び出し側に渡すだけで、ファイルには書かない。書くのは `smoke.ts`・`calibrate.ts` の実行スクリプトの部分
- [5] 記録は、予想どおりだったかと決議（失敗ならエラー文）を 1 行ずつ `eval/results/` の JSONL に追記したもの
- [6] 動作確認は、議案ごとの一致回数から合否を出す
- [7] 較正は、`runSmoke` を 1 回ずつで呼び、記録から指標を集計して閾値を提案する。閾値は自動では変えない
