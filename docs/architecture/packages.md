# パッケージの依存

[設計の入口](../architecture.md)から分けた詳細。用語は [GLOSSARY.md](../../GLOSSARY.md) にある。

pnpm workspaces のモノレポで、`packages/` は共有するもの、`apps/` は実行するもの。矢印は「値として import する」向き（型だけの import は実行時の依存にならないので数えない）。下の 2 つのパッケージは何にも依存せず、外部 API に触れるのは `@magi/gemini` だけ。

```mermaid
graph TD
  CLI["[1] @magi/cli<br/>apps/cli"] --> G["[3] @magi/gemini<br/>packages/gemini"]
  EV["[2] @magi/eval<br/>apps/eval"] --> G
  CLI --> ENV["[4] @magi/env<br/>packages/env"]
  EV --> ENV
  CLI --> CORE["[5] @magi/core<br/>packages/core"]
  EV --> CORE
  G --> CORE
  W["[6] @magi/web<br/>apps/web"] --> CORE
  A["[7] @magi/api<br/>apps/api"] --> G
  A --> ENV
  A --> CORE
```

- [1] `@magi/cli` は入口。採決と採点役を組み立てて、表示する
- [2] `@magi/eval` は動作確認と較正。CLI を通さずに採決を直接呼ぶ
- [3] `@magi/gemini` は採点役（`Scorer`）の Gemini による実装。`@google/genai` を使い、`@magi/core` の `QuotaExhausted` を値として使う
- [4] `@magi/env` はリポジトリ直下の `.env` を読むだけ。CLI・評価・API が起動時に呼ぶ
- [5] `@magi/core` は型・判定・採決・ユニットの定義。外部に依存しないので、画面からも CLI からも使える
- [6] `@magi/web` は画面（Next.js）。`@magi/core` は型とユニットの表示名のためだけに使い、採決は HTTP で API に頼む（`@magi/api`・`@magi/gemini` への import の依存は無い）
- [7] `@magi/api` は API（Hono）。採点役を組み立てて採決を呼ぶ。CLI と同じ組み合わせで、入口が HTTP になったもの

画面（`@magi/web`）を除くパッケージは `.ts` をそのまま公開し（`package.json` の `exports`）、ビルドの手順を持たない。画面は Next.js がビルドし、`@magi/core` を `transpilePackages` で取り込む。パッケージの中の依存は次のとおり。

| パッケージ | ファイル | 値として import するもの |
| --- | --- | --- |
| `@magi/core` | `index.ts` | 下の 4 つを公開するだけ |
| `@magi/core` | `council.ts` | `judge.ts` |
| `@magi/core` | `judge.ts` | なし |
| `@magi/core` | `units.ts` | `schema.ts` |
| `@magi/core` | `schema.ts` | なし |
| `@magi/eval` | `calibrate.ts` | `smoke.ts`・`stats.ts` |
| `@magi/eval` | `smoke.ts`・`stats.ts` | 同じパッケージの中では、なし |
