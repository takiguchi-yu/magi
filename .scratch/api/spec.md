# API と画面からの採決

CLI と同じ採決を HTTP の API（`apps/api`）で受け、画面（`apps/web`）のフォームから実行できるようにする。用語は `GLOSSARY.md`、構成は `docs/architecture/system.md`。

**Status:** 実装済み（2026-11-02）
**Blocked by:** なし

## 決めたこと（2026-11-02、ユーザーの回答）

| 項目 | 決定 |
| --- | --- |
| API の置き場所 | 別のサーバー `apps/api`（`@magi/api`） |
| 道具 | Hono（Node では `@hono/node-server` で動かす） |
| 画面からの呼び方 | Next.js の rewrites で、画面と同じオリジンの `/api/*` を API サーバーへ転送する（CORS は要らない） |
| 画面の範囲 | 議案の入力と結果表示の最小のフォーム。見た目は作り込まない |
| 認証 | 付けない。手元の API は localhost で使う前提。公開サイトは匿名で、1 日の回数の上限を付ける（[site-spec.md](../launch/site-spec.md) の R1〜R6） |

Claude が決めたこと: API のポートは既定で 8787（Next.js の既定の 3000 と重ならない）。エラーの形は RFC 9457（`application/problem+json`）。API キーは CLI と同じリポジトリ直下の `.env` から読む（`@magi/env`）。

## 設計パス

| 概念 | 責務（変わる理由） | 置き場所 |
| --- | --- | --- |
| API の振る舞い（入力の検査・採決・エラーの対応づけ） | API の約束が変わるとき | `apps/api/src/app.ts` の `createApp`（採点役を引数で受け取る） |
| サーバーの起動（.env・API キー・ポート） | 動かし方が変わるとき | `apps/api/src/server.ts` |
| 転送 | API の場所が変わるとき | `apps/web/next.config.ts` の `rewrites` |
| フォーム | 画面の入力と表示が変わるとき | `apps/web/app/resolution-form.tsx`（クライアントコンポーネント） |

依存の向き: `@magi/api` → `@magi/core`・`@magi/gemini`・`@magi/env`。画面は API を HTTP でだけ呼び、`@magi/gemini` には依存しない。
採用したパターン: 採点役を `createApp` の引数で受け取る（CLI の `run` と同じ形）。テストでは偽の採点役を渡す。

## 要件

### API

| ID | 要件 |
| --- | --- |
| R1 | `[WHEN]` `POST /resolutions` に議案が届いたとき、API は 3 ユニットに採決させ、決議（CLI の `--json` と同じ形）を 200 で返す。 |
| R2 | `[WHERE]` 本文の `unanimous` が `true` の構成では、API は全会一致で採決する。無いか `false` なら過半数で採決する。 |
| R3 | `[IF]` 本文が JSON のオブジェクトでない場合、API は 400 を返す。 |
| R4 | `[IF]` `proposition` が文字列でない、または空白だけの場合、API は 400 を返す。 |
| R5 | `[IF]` `unanimous` が真偽値以外で指定された場合、API は 400 を返す。 |
| R6 | `[IF]` 採決が上限やクレジット切れ（`QuotaExhausted`）で失敗した場合、API は 503 を返し、待ち時間が分かれば `Retry-After`（秒、切り上げ）を付ける。 |
| R7 | `[IF]` 採決がそれ以外の理由で失敗した場合（`CouncilError`）、API は 502 を返す。`detail` には失敗したユニットだけを書き、生のエラー文は返さない（R6 の 503 も同じ）。ログに何を出すかは [site-spec.md](../launch/site-spec.md) の R8・R9。 |
| R8 | `[IF]` 想定外のエラーが起きた場合、API は 500 を返し、エラーの中身は返さない。 |
| R9 | `[ALWAYS]` API のエラーは RFC 9457 の `application/problem+json`（`type`・`title`・`status`・`detail`）で返す。 |
| R10 | `[WHEN]` `GET /health` が届いたとき、API は 200 で `{"status":"ok"}` を返す。 |
| R11 | `[IF]` 環境変数 `GEMINI_API_KEY` が無い場合、手元の API のサーバーは起動せずに案内を標準エラーに書き、終了コード 1 で終わる。 |
| R12 | `[WHERE]` 環境変数 `MAGI_API_PORT` がある構成では、手元の API はそのポートで待ち受ける。無ければ 8787 で待ち受ける。 |
| R18 | `[IF]` `MAGI_API_PORT` が 1〜65535 の整数でない場合、手元の API のサーバーは起動せずに案内を標準エラーに書き、終了コード 1 で終わる。 |

### 画面

| ID | 要件 |
| --- | --- |
| R13 | `[WHERE]` 画面の開発サーバーを使う構成では、Next.js は `/api/*` を API のサーバー（環境変数 `MAGI_API_URL`、既定は `http://localhost:8787`）へ転送する。公開サイトでは、同じ Worker が受ける（site-spec の R10）。 |
| R19 | `[WHERE]` 画面の開発サーバーを使う構成では、Next.js の転送は API の応答を 180 秒まで待つ。API の採決の締め切り（R20、150 秒）より長くして、締め切りの 504 が画面まで届くようにする。 |
| R20 | `[IF]` 採決が 150 秒以内に終わらない場合、API は 504 を返す。締め切りを過ぎても裏の採点は止めない（採点役の最悪の待ち時間は、上限での再送を含めると数分になるため）。 |
| R14 | `[WHEN]` フォームで議案を送ったとき、画面は `/api/resolutions` に POST し、決議・各ユニットの採点・判定・理由・付帯条件を表示する。 |
| R15 | `[WHILE]` 採決を待っている間、画面は送信ボタンを押せなくし、待っていることを表示する。 |
| R16 | `[IF]` API がエラーを返した場合、画面は `detail` を表示する。 |
| R17 | `[ALWAYS]` 画面は入力欄の近くに、議案の送り先（Google の Gemini API）と、個人情報・機密を書かない注意を表示する。 |

## API の契約

`POST /resolutions`

- 事前: 本文は `{"proposition": string, "unanimous"?: boolean}`。`proposition` は空白だけでなく、200 文字以内
- 事後: 200 なら本文は `Resolution`（`packages/core/src/schema.ts`）。前後の空白を落とした議案で採決する
- 事前条件を破られた場合は R3〜R5（400）

| 状況 | ステータス | `title` |
| --- | --- | --- |
| 本文が JSON のオブジェクトでない | 400 | 本文が JSON のオブジェクトではない |
| 議案が無い・空白だけ | 400 | 議案が空 |
| 議案が 200 文字を超える | 400 | 議案が長すぎる |
| 1 日の回数の上限（公開サイトだけ） | 429 | 今日の採決は終了 |
| `unanimous` が真偽値でない | 400 | unanimous が真偽値ではない |
| 全モデルが上限・クレジット切れ | 503 | 採点役が使えない |
| ユニットの採点の失敗 | 502 | 採点に失敗した |
| 150 秒以内に終わらない | 504 | 採決が時間内に終わらなかった |
| 想定外 | 500 | サーバーの内部エラー |

## 完了条件

- [x] R1〜R12・R18・R20 のテストが通る（`apps/api/src/app.test.ts` 12 件と `server.test.ts` 3 件）
- [x] R13〜R17・R19 を実機で確かめた（両方のサーバーを立て、画面の `/api/resolutions` 経由で実際の Gemini の決議が約 8 秒で返った。ブラウザでフォームから送ると「採決中…」でボタンが押せなくなり、決議・採点・理由が表示された。API を止めて送ると原因の分かる案内が出た。1 回目は転送の既定の待ち時間 30 秒で切れたので、R19 で 180 秒に延ばした）
- [x] `pnpm test`・`pnpm typecheck`・`pnpm lint`・`pnpm format:check` が通る
- [x] CONTRIBUTING.md・docs/architecture.md・README.md を更新した
