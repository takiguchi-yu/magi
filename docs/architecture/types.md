# 型（クラス図）

[設計の入口](../architecture.md)から分けた詳細。用語は [GLOSSARY.md](../../GLOSSARY.md) にある。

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
| [1] `Unit` | `packages/core/src/units.ts` | ユニットの定義。閾値は +1 以上の整数で、較正で動かす |
| [2] `UnitReport` | `packages/core/src/schema.ts` | 採点役の出力。賛否は含まない（ADR 0001）。`model` は採点したモデル名で、採点役が分かる場合だけ入る |
| [3] `JudgedUnit` | `packages/core/src/schema.ts` | 採点に閾値を当てた判定。反対なら付帯条件は `null` |
| [4] `Resolution` | `packages/core/src/schema.ts` | 決議。CLI の `--json` はこの形をそのまま出す |
| [5] `Scorer` | `packages/core/src/council.ts` | 採点役の契約。Gemini の実装は `createGeminiScorer` |
| [6] `QuotaExhausted` | `packages/core/src/council.ts` | 上限やクレジット切れで、当面は採点できないことの印 |
| [7] `CouncilError` | `packages/core/src/council.ts` | 採決の失敗。どのユニットが何で失敗したかを持つ |
| [8] `InvalidUnitReport` | `packages/core/src/schema.ts` | 採点役の出力が −5〜+5 の整数でないなど、形が不正 |

評価で使う型は `apps/eval/src/smoke.ts`（`SmokeCase`・`RunRecord`・`SmokeReport`）と `apps/eval/src/calibrate.ts`（`CalibrationReport`・`UnitMetrics`）にある。
