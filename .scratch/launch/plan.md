# 一般公開の計画

MAGI の画面を一般公開する。費用を月 0 円（上限 1,000 円）に収め、Cloudflare に置く。

**Status:** 計画済み（まだ作業していない）
**Blocked by:** 手順 1 に要る Cloudflare のアカウントと API トークン（ユーザーが用意する。末尾の「ユーザーが用意するもの」）

## 決めたこと（2026-11-04、ユーザーとの問答で）

| 論点 | 決めたこと | 理由と出典 |
| --- | --- | --- |
| 広告 | 載せない | エヴァの公式ガイドラインは、広告を目的とする行為を無償でも商用利用とし、個別の許諾が要るとしている（https://www.khara.co.jp/guideline/ の項目 1）。エヴァの要素（名前・審議画面）を残すほうを選んだ |
| 目的 | 運営費を抑えて公開する | 広告をやめたので、費用は無料枠と回数の上限で抑える |
| 採点の AI | Cloudflare Workers AI の `gemma-4-26b-a4b-it` | 1 日 10,000 neurons まで無料。Free プランは超えるとエラーで止まり、課金されない（https://developers.cloudflare.com/workers-ai/platform/pricing/ ）。入力は学習に使われない（https://developers.cloudflare.com/workers-ai/platform/data-usage/ ）。日本語は Swallow の日本語平均 0.646（https://swallow-llm.github.io/leaderboard/index-post.ja.html 、調査のサブエージェントが確認した値で、自分では開いていない） |
| 置き場所 | 画面も API も Cloudflare Workers | Workers の Free プランは 1 日 100,000 リクエスト（https://developers.cloudflare.com/workers/platform/pricing/ ）。Workers AI を binding で呼べ、画面・API・AI が 1 つのアカウントにまとまる。Hono が Workers で動くこと、画面を静的に書き出せることは、手順 3・4 で公式文書を読んで確かめる |
| 費用の負担 | 運営者が払う（実際は無料枠に収める） | 利用者に API キーを求めない |
| 利用者の見分け | 匿名。IP ごとに 1 日 10 回まで | アカウントを作らない |
| サイト全体の上限 | Workers AI の無料枠で止まる | 上限に達したら「今日の採決は終了」と出す。1 日に何採決できるかは、手順 1 で実際の消費を測ってから書く（下の「試算」） |
| 予算 | 月 1,000 円まで | — |
| URL | まずは無料のサブドメイン（workers.dev） | 独自ドメインはあとから足せる |
| 手元の Gemini | CLI と動作確認・較正では残す | 公開サイトは Workers AI。2 つの AI で採点の当たり方を比べられる |
| ボット対策 | 最初は入れない。困ったら Cloudflare Turnstile を足す | 費用の危険は無料枠の上限で 0。IP を変えた大量の呼び出しで、その日ほかの人が使えなくなることは受け入れる |
| 議案の保存 | 保存しない。ログは回数・エラーの種別・ステータスだけ | 個人的な内容を預からない |
| 注意書き | 送り先を「Cloudflare の AI」に書き換える | 送り先を正しく知らせる |

## アシスタントが仮定したこと（違えば直す）

| 論点 | 仮定 | 理由 |
| --- | --- | --- |
| 1 日の区切り | UTC の 0 時（日本時間の 9 時） | Workers AI の無料枠も UTC の 0 時に戻る（料金ページ「All limits reset daily at 00:00 UTC」）。そろえると、案内が 1 つで済む |
| IP の持ち方 | そのまま残さず、運営者だけが知る値を混ぜたハッシュにし、UTC の日付と組にして数え、日が替わったら消す | 「議案を保存しない」と同じく、利用者の情報を残さない |
| gemma-4 の合格の線 | Gemini と同じ動作確認の基準（`docs/architecture/evaluation.md`）: 4 件とも、5 回中 4 回以上が予想の符号どおり | 今の採用の基準をそのまま使う |

不変条件: Cloudflare のアカウントは **Workers Free のまま上げない**。Workers Paid では、無料枠を超えた分が 1,000 neurons あたり $0.011 で課金され、「上限で止まる」が成り立たなくなる（料金ページ）。

採らなかった案:

| 案 | 採らなかった理由 |
| --- | --- |
| Vercel の Hobby | 広告を載せると不可（https://vercel.com/docs/limits/fair-use-guidelines ）。広告をやめた今は使えるが、Workers AI と別のサービスになり、トークンの管理も要る |
| Google Cloud Run | 今の Node のサーバーをそのまま動かせる（タイムアウトは最大 60 分、https://docs.cloud.google.com/run/docs/configuring/request-timeout ）が、AI を Workers にしたので、置き場所も同じ Cloudflare にまとめた |
| Gemini の無料枠 | 入力が製品の改善に使われ、欧州（EEA・スイス・英国）の利用者には有料サービスしか提供できない（https://aistudio.google.com/docs/terms 、調査のサブエージェントが原文を確認） |
| Gemini の有料枠 | 1 日 600 呼び出し・入力 300・出力 150 トークンと仮定すると、3.1 Flash-Lite（入力 $0.25・出力 $1.50 / 100 万トークン、https://aistudio.google.com/docs/pricing ）で月約 $5.4 の費用がかかる（調査のサブエージェントの試算） |
| 自前で動かすオープンモデル | CPU だけの無料の VM では、1 回に数十秒かかる見込み（調査のサブエージェントの試算。公式の計測値は見つからなかった） |

## 手順

1. **gemma-4 の試験**（インフラより先にやる。手元の Node から REST で呼ぶ）
   - Workers AI を REST で呼ぶ採点役を `packages/` に足す（`packages/core/src/council.ts` の `Scorer` の契約に合わせる）。`.env.example` に `CLOUDFLARE_ACCOUNT_ID=` と `CLOUDFLARE_API_TOKEN=` を足す
   - 動作確認の実行器（`apps/eval/src/smoke.ts`。今は Gemini に固定）で、採点役を選べるようにする
   - スキーマは、`packages/core/src/schema.ts` の `UNIT_REPORT_JSON_SCHEMA` をそのまま `response_format` の `json_schema` で送る。gemma-4 は JSON Mode の対応一覧（https://developers.cloudflare.com/workers-ai/features/json-mode/ ）に載っていないので、守らないときは次の順に下げる: `json_object` で受けてアプリ側で検証する → `response_format` を付けずに受け、アプリ側で検証する（今の `parseUnitReport` が検証する）
   - 動作確認の議案（`apps/eval/cases/smoke.json` の 4 件）を gemma-4 で回す。**合格の線は Gemini と同じ動作確認の基準（`docs/architecture/evaluation.md`）**: 4 件とも、5 回中 4 回以上が予想の符号どおり
   - Workers AI の採点役の再送の方針を決めて書く: 再送するステータスと回数、無料枠の使い切りは再送せずに `QuotaExhausted`（`packages/core/src/council.ts`）を投げる、`JSON Mode couldn't be met` のエラー（JSON Mode のページ）は出力が不正なとき（`InvalidUnitReport`）と同じく 1 回だけ取り直す
   - 無料枠を使い切ったときの実際の応答（ステータス・エラーコード・本文）を記録する。料金ページには「further operations will fail with an error」とあるだけで形が書かれていないので、公式文書で見つからなければ実物を取る
   - 1 回の採点で実際に消費した neurons を測り、1 日に何採決できるかを置き直す（gemma-4 は推論するモデルで、推論のトークンが消費に乗る見込み）
   - 合格しなければ、指示文か閾値を見直す。それでも合格しなければ AI の選択をやり直す
2. **採点役を Workers の binding でも呼べるようにする**: 公開サイトの Worker は binding で、手元の動作確認は REST で、同じ採点役を使う（呼び方だけを差し替える）。Gemini の採点役は残す
3. **API を Workers で動かす**
   - Hono を Workers で動かす（公式文書で手順を確かめる）
   - IP ごとの回数の数え方（KV・D1・Durable Objects のどれにするか）を公式文書を読んで決める。IP は運営者だけが知る値を混ぜてハッシュにし、UTC の日付と組にして数え、日が替わったら消す（TTL を付ける）
   - Hono のルートに `/api` の前置きを付ける（`basePath("/api")` など）。今は Next.js の rewrites が `/api` を外して転送しており（`apps/web/next.config.ts`）、Hono のルートは `/resolutions` と `/health`（`apps/api/src/app.ts`）なので、rewrites をやめると画面の `fetch("/api/resolutions")` が 404 になる
   - `.scratch/api/spec.md` の R11（`GEMINI_API_KEY` が無いと起動しない）・R12・R18（ポート）は Workers では成り立たないので、手元の開発だけの要件にするか廃止するかを決めて書き直す
   - ログに出すものを、回数・エラーの種別・ステータスに限る。今の `apps/api/src/app.ts` は 2 か所で出している。`console.error(error.message)`（`CouncilError` のとき）は、各ユニットの失敗の文をつないだもので、提供元の応答の本文を含む。最後の `console.error(error)` は想定外のエラーを丸ごと出す。どちらも議案が混ざりうるので両方を直す
4. **画面を静的に書き出し、同じ Worker から配る**
   - Next.js の静的書き出しは rewrites などに対応しない（https://nextjs.org/docs/app/guides/static-exports の「Unsupported Features」）。同じオリジンの Worker が `/api/*` を受けるので、`apps/web/next.config.ts` の rewrites と `proxyTimeout` はやめる
   - `cacheComponents`・`partialPrefetching` が静的書き出しと両立するかを確かめる（未確認）
   - `.scratch/api/spec.md` の R13（Next.js の転送）・R19（転送で 180 秒待つ）は、手元の開発だけの要件にするか廃止するかを、ここで決めて書き直す
5. **上限に達したときの表示と、注意書きの書き換え**
   - IP の上限と、サイト全体の上限（無料枠の使い切り）で「今日の採決は終了（日本時間の 9 時に戻る）」と出す
   - 注意書き（`apps/web/app/resolution-form.tsx:95`）の送り先を Cloudflare の AI に書き換え、`.scratch/api/spec.md` の R17 に送り先を知らせることも足す
   - API のエラー文から「Gemini」を外す（`apps/api/src/app.ts` の 504 の文「Gemini が混雑しているか…」など）。画面にそのまま出る（R16）ため
6. **公開**: workers.dev に配備し、手元から動作を確かめる

## 試算（手順 1 で置き直す）

1 呼び出しを入力約 400・出力約 115 トークンと仮定すると、料金ページの単価（入力 9,091、出力 27,273 neurons / 100 万トークン）で約 6.8 neurons になる。1 採決は 3 呼び出しなので、1 日 10,000 neurons で約 490 採決。推論のトークンと再送の分は入れていないので、実際はこれより少ない見込み。

## 完了条件

- [ ] 手順 1: gemma-4 が `UNIT_REPORT_JSON_SCHEMA` の形で採点を返す（どの段の受け方で返ったかも書く）
- [ ] 手順 1: 動作確認の 4 件で、gemma-4 が合格の線（4 件とも 5 回中 4 回以上）を満たす。Gemini の結果と並べて記録した
- [ ] 手順 1: 1 採点の実際の消費 neurons を測り、1 日の採決数を書き直した
- [ ] 手順 1: 無料枠を使い切ったときの実際の応答を記録した
- [ ] 手順 2: 同じ採点役を binding と REST の両方で呼べる
- [ ] 手順 3: 記録した実際の応答を入力に、採点役が再送せずに `QuotaExhausted` を投げるテストが通る
- [ ] 手順 3・4: `.scratch/api/spec.md` の R11〜R13・R18・R19 を書き直した
- [ ] 手順 5: R17 に送り先を知らせることを足し、API のエラー文から「Gemini」を外した
- [ ] 公開した URL で採決できる（画面の `/api/resolutions` が API に届くことも、これで確かめる）。同じ IP の 11 回目は「今日の採決は終了」になる
- [ ] 無料枠を使い切ったとき、画面に「今日の採決は終了」が出る。確かめ方: 記録した応答を返す偽の採点役で API を動かす（実際に使い切るのは 1 日を潰すので、しない）
- [ ] アカウントが Workers Free のまま（ダッシュボードで確かめる）
- [ ] ログに議案の文とモデルの出力が出ない（エラーを起こしてログを読んで確かめる）
- [ ] 回数を数える記録に、IP がそのまま残らない
- [ ] 注意書きが送り先を Cloudflare の AI と書いている

## ユーザーが用意するもの

- Cloudflare のアカウント（Free プラン）
- 手順 1 の試験に使う、Workers AI の権限を持つ API トークンとアカウント ID。リポジトリ直下の `.env` に `CLOUDFLARE_ACCOUNT_ID=` と `CLOUDFLARE_API_TOKEN=` で書く（`.env` は git に入らない）
