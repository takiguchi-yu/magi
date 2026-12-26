# Workers AI の採点役の仕様

公開サイトで使う採点役（`packages/workers-ai`）と、それを試す動作確認の振る舞い。計画は [plan.md](plan.md)、採点・採決の要件は [.scratch/phase1/spec.md](../phase1/spec.md) にある。

**Status:** 実装済み（2026-12-26。gemma-4 は動作確認で不合格。[gemma-trial.md](gemma-trial.md)）

## 要件

| ID | 要件 |
| --- | --- |
| R1 | `[ALWAYS]` 採点役は、ユニットの指示文を system、議案を user のメッセージにし、`UNIT_REPORT_JSON_SCHEMA` を `response_format` の `json_schema` に入れて送る。推論は使わない。 |
| R2 | `[WHEN]` 出力が採点の形を満たすとき、採点役は採点に使ったモデル名を付けて返す。 |
| R3 | `[IF]` 無料枠の使い切り（コード 3036）が返った場合、採点役は再送せずに `QuotaExhausted` を投げる。待ち時間は次の UTC 0 時までにする。 |
| R4 | `[IF]` 混雑（コード 3040）が返った場合、採点役は待ち時間を倍にしながら最大 5 回まで再送する。 |
| R5 | `[IF]` 再送しても混雑のままの場合、採点役はそのエラーを投げる。 |
| R6 | `[IF]` 出力が採点の形を満たさないか、`JSON Mode couldn't be met` が返った場合、採点役は 1 回だけ取り直す。 |
| R7 | `[IF]` 取り直しても不正な場合、採点役は `InvalidUnitReport` を投げる。 |
| R8 | `[IF]` それ以外のエラーが返った場合、採点役は再送せずにそのエラーを投げる。 |
| R9 | `[WHEN]` 応答に使用量が付いていたとき、採点役は取り直した分も含めて 1 応答ごとに `onUsage` へ渡す。 |
| R10 | `[WHERE]` `pnpm smoke` に `--scorer workers-ai` が指定された構成では、smoke は wrangler のログインで Workers AI の binding を呼んで採点し、最後に消費 neurons と 1 日の採決数を表示する。 |
| R11 | `[KEEP][ALWAYS]` `--scorer` の指定が無ければ、smoke は引き続き Gemini で採点する。 |
| R12 | `[IF]` Gemini を選んで `GEMINI_API_KEY` が無いか、採点役の名前が不正な場合、smoke は API を呼ばずに案内を標準エラーに書き、終了コード 2 で終わる。 |

## 契約

`createWorkersAiScorer({ run, … }): Scorer`

- 事前: `run` は `(モデル名, 入力)` を受け、モデルの出力を返す。失敗は、文の先頭にコードが付いたエラー（`5007: No such model …`）で投げる
- 事後: 返す採点は `parseUnitReport` を通ったもの
- 不変: 議案とモデルの出力をログに出さない。エラーの文は Cloudflare のものをそのまま渡す（ログに何を出すかは API が決める）
