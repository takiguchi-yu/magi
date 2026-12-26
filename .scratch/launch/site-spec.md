# 公開サイトの仕様

画面と API を 1 つの Cloudflare Worker（`apps/site`）から配る公開サイトの振る舞い。計画は [plan.md](plan.md)、API の要件は [.scratch/api/spec.md](../api/spec.md)、画面の見た目は [.scratch/web-design/spec.md](../web-design/spec.md) にある。

**Status:** 実装済み（公開はまだ）

## 設計パス

| 概念 | 責務（変わる理由） | 置き場所 |
| --- | --- | --- |
| 数え方 | 1 日の上限と区切りが変わるとき | `apps/site/src/quota.ts`（純粋な関数。記録を受け取り、新しい記録と可否を返す） |
| 記録の置き場所 | Cloudflare の保存の仕組みが変わるとき | `apps/site/src/worker.ts` の `VoteCounter`（Durable Object） |
| 入口 | 配り方が変わるとき | `apps/site/src/worker.ts` の既定の公開 |
| API の約束 | 入力・応答が変わるとき | `apps/api/src/app.ts`。数える仕組みは知らず、`admit` に可否を聞くだけ |

依存の向き: `@magi/site` → `@magi/api`・`@magi/gemini`・`@magi/core`。`@magi/api` は `@magi/site` を知らない。

## 要件

### 回数の上限

| ID | 要件 |
| --- | --- |
| R1 | `[WHEN]` 検査を通った議案が届いたとき、公開サイトは採決の前に 1 回と数える。採点に失敗しても戻さない。 |
| R2 | `[IF]` 同じ利用者のその日の採決が 3 回に達している場合、API は採点せずに 429 と、日本時間の次の 0 時までの `Retry-After` を返す。 |
| R3 | `[IF]` サイト全体のその日の採決が 10 回に達している場合、API は採点せずに 429 と、日本時間の次の 0 時までの `Retry-After` を返す。 |
| R4 | `[WHEN]` 日本時間の 0 時を過ぎたとき、公開サイトは回数を 0 から数え直し、前の日の記録を消す。 |
| R5 | `[ALWAYS]` 公開サイトは IP アドレスをそのまま残さず、運営者だけが知る値と日付を混ぜたハッシュで数える。 |
| R6 | `[ALWAYS]` 公開サイトは、IPv6 の利用者を先頭 64 ビットで見分ける（1 つの契約に /64 以上が割り当てられ、下位の桁は自由に変えられるため）。 |

### API（`apps/api`）

| ID | 要件 |
| --- | --- |
| R7 | `[IF]` 議案が 200 文字を超える場合、API は 400 を返す。 |
| R8 | `[ALWAYS]` 公開サイトのログには、エラーの種類・ステータス・ユニットだけを出し、議案・モデルの出力・エラーの文を出さない。Cloudflare の呼び出しごとの自動の記録も切る。 |
| R9 | `[KEEP][ALWAYS]` 手元の API（`pnpm api`）は、引き続きエラーの中身をログに出し、回数を数えない。 |

### 配り方

| ID | 要件 |
| --- | --- |
| R10 | `[WHEN]` `/api/*` が届いたとき、Worker は `/api` を外して API に渡す。 |
| R11 | `[WHEN]` それ以外のパスが届いたとき、Cloudflare は書き出した画面を返し、無ければ 404 のページを返す。 |
| R12 | `[ALWAYS]` 採点には `gemini-3.8-flash` だけを使う（ほかのモデルに切り替えると、費用の見積もりと採点の質が変わるため）。 |

### 画面（`apps/web`）

| ID | 要件 |
| --- | --- |
| R13 | `[ALWAYS]` 画面は、1 日の上限・議案の送り先・送った議案の扱いを入力欄の近くか紹介文に出す。 |
| R14 | `[ALWAYS]` 画面は、個人が作った非公式のファン作品であることと、連絡先（GitHub の Issues）を出す。 |
| R15 | `[ALWAYS]` 公開サイトは、共有カード（OGP）・robots.txt・sitemap.xml を持つ。 |
| R16 | `[ALWAYS]` 画面の HTML は、公開したコミットの先頭 7 文字を `<meta name="version">` に持つ（本番に出たかを確かめるため）。 |

## 契約

`admit(request): Promise<Admission>`

- 事前: 議案は検査済み
- 事後: `{ ok: true }` なら 1 回と数え終えている。`{ ok: false }` なら数えておらず、`scope`（`visitor` か `site`）と `retryAfterMs` を持つ
- 不変: 同時に届いても上限を超えない（1 つの Durable Object が順に数える）

## 知っておくこと

- Durable Object の SQLite は、過去 30 日の状態に戻せる（https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ ）。消した記録も、その間は Cloudflare の中に残りうる。残るのはハッシュで、IP アドレスではない
- IP を変えれば、1 人でサイト全体の 10 回を使い切れる。困ったら Turnstile を足す（[plan.md](plan.md)）
