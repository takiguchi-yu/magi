# 設計

MAGI の構成・型・処理の流れの入口。考え方は [concept.md](concept.md)、用語は [GLOSSARY.md](../GLOSSARY.md)、戻しにくい判断の理由は [adr/](adr/)、要件（R1〜）は [.scratch/phase1/](../.scratch/phase1/) にある。

| 文書 | 中身 |
| --- | --- |
| このページの「システム構成」 | 利用者から Gemini までの部品と、それぞれの役目 |
| [architecture/packages.md](architecture/packages.md) | パッケージの依存と、パッケージの中のファイルの依存 |
| [architecture/types.md](architecture/types.md) | 型（クラス図） |
| [architecture/voting-flow.md](architecture/voting-flow.md) | 採決の流れ |
| [architecture/scorer-retry.md](architecture/scorer-retry.md) | 採点役の再送とモデルの切り替え |
| [architecture/evaluation.md](architecture/evaluation.md) | 評価の仕組み（動作確認と較正） |

## システム構成

```mermaid
graph LR
  U["[1] 利用者"] --> CLI["[2] CLI<br/>apps/cli/src/cli.ts"]
  U --> W["[11] 画面<br/>apps/web"]
  W -->|/api/* を転送| API["[12] API<br/>apps/api"]
  API --> C
  ENV["[3] .env<br/>packages/env"] --> CLI
  ENV --> API
  CLI --> C["[4] 採決<br/>packages/core/src/council.ts"]
  C --> S["[5] 採点役<br/>packages/gemini/src/gemini.ts"]
  S --> G["[6] Gemini API"]
  C --> J["[7] 判定と決議<br/>packages/core/src/judge.ts"]
  DEF["[8] ユニットの定義<br/>packages/core/src/units.ts"] --> C
  DEF --> S
  EV["[9] 評価<br/>apps/eval"] --> C
  EV --> R["[10] apps/eval/results/<br/>採決の記録"]
```

- [1] 利用者は議案を 1 文で CLI に渡す
- [2] CLI は引数を読み、初回は注意を出して止まる。2 回目以降は採決を呼び、決議を表示するか JSON で出す
- [3] `.env` はリポジトリ直下のものを起動時に読む。シェルの環境変数が優先される
- [4] 採決は、3 ユニットの採点を並列に頼み、判定と決議をまとめる。1 ユニットでも失敗したら決議を出さない
- [5] 採点役は、ユニットごとの指示文と議案を Gemini に送り、返ってきた JSON を検査して採点にする
- [6] Gemini API。モデルは `gemini-3.8-flash` → `3.7` → `3.6` の順に使う
- [7] 判定と決議は純粋関数。採点が閾値以上なら賛成、採決規則で可決か否決かを決める
- [8] ユニットの定義（価値軸・閾値・表示名）。採点役の指示文もここから作る
- [9] 評価（動作確認 `pnpm smoke` と較正 `pnpm calibrate`）は、CLI を通さずに採決を直接呼ぶ
- [10] 評価の実行スクリプトは採決ごとの記録を JSONL に残す。実行のたびに増えるうえ、較正の記録は実際の判断を含みうるので git に入れない
- [11] 画面（Next.js）は議案の入力欄と結果を出す。Gemini は直接呼ばず、同じオリジンの `/api/*` を API のサーバーへ転送する（CORS は要らない）
- [12] API（Hono）は `POST /resolutions` で議案を受け、CLI と同じ採決を呼んで決議を返す。エラーは RFC 9457 の problem details で返し、採決が 150 秒以内に終わらなければ 504 を返す（画面の転送は 180 秒まで待つ）。認証は無い（localhost で使う前提）
