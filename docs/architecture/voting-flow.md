# 採決の流れ

[設計の入口](../architecture.md)から分けた詳細。用語は [GLOSSARY.md](../../GLOSSARY.md) にある。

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

- [1] CLI（`apps/cli/src/cli.ts`）。画面から使うときは API（`apps/api`）が、動作確認と較正では評価の実行スクリプトが、ここに替わる
- [2] 採決（`packages/core/src/council.ts` の `convene`）
- [3] 採点役（`packages/gemini/src/gemini.ts`）。3 ユニットぶん並列に呼ばれる
- [4] Gemini API
- [5] 判定（`packages/core/src/judge.ts`）
- [6] CLI は議案と採決規則（既定は過半数、`--unanimous` で全会一致）を採決に渡す
- [7] 採決は各ユニットの採点役に、そのユニットの定義と議案だけを渡す。ほかのユニットの採点は見せない
- [8] 採点役は、ユニットごとの指示文（担当する関心事と、採点に含めない関心事）と議案を送る
- [9] Gemini は構造化出力で `score`・`reasoning`・`condition` の JSON を返す
- [10] 採点役は JSON を検査して採点にする。出力が不正（空、JSON でない、−5〜+5 の整数でないなど）なら 1 回だけ取り直す
- [11] 採決は、3 つとも採点できたら判定に回す。1 つでも失敗したら `CouncilError` を投げて止まる
- [12] 判定は、採点が閾値以上なら賛成とし、採決規則で可決か否決かを決める。可決なら賛成側の付帯条件を集める
- [13] 決議を CLI に返す
