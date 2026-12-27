# 一般公開の計画

MAGI の画面を一般公開する。費用を月 1,000 円までに収め、Cloudflare に置く。

**Status:** 公開済み（https://magi.higashi-kaijin.workers.dev ）。残りは「公開してから確かめること」の未達の 1 件（CPU 時間）
**Blocked by:** なし

## 決めたこと（2026-11-04 と 2026-12-26、ユーザーとの問答で）

| 論点 | 決めたこと | 理由と出典 |
| --- | --- | --- |
| 広告 | 載せない | エヴァの公式ガイドラインは、広告を目的とする行為を無償でも商用利用とし、個別の許諾が要るとしている（https://www.khara.co.jp/guideline/ の項目 1） |
| 目的 | 運営費を抑えて公開する | 広告をやめたので、費用は回数の上限と前払いで抑える |
| 採点の AI | Gemini 3.8 Flash の有料枠（`gemini-3.8-flash`）だけを使う | gemma-4 は動作確認に不合格で、指示文を見直しても良くならなかった。可決・否決の一致は Gemini 3.8 Flash が 20 回中 18〜19、gemma-4 が 13（[gemma-trial.md](gemma-trial.md)）。有料枠では、Google は議案を製品の改善に使わない（https://ai.google.dev/gemini-api/terms ） |
| 置き場所 | 画面も API も Cloudflare Workers | Workers の Free プランは 1 日 100,000 リクエストで、画面のファイルへのリクエストは無料・無制限（https://developers.cloudflare.com/workers/platform/pricing/ ）。画面・API・回数の記録（Durable Object）が 1 つのアカウントにまとまる |
| 費用の負担 | 運営者が払う | 利用者に API キーを求めない |
| 利用者の見分け | 匿名。IP ごとに 1 日 3 回まで | アカウントを作らない。全体の上限が 10 回なので、1 人で使い切りにくくする |
| サイト全体の上限 | 1 日 10 採決。達したら「今日の採決は終了」と出す | 1 採決が約 $0.0152（2027-01-01 からの単価）なので、月 300 採決で約 $4.6 |
| 予算 | 月 1,000 円まで | — |
| 名前と画面 | 今のまま（MAGI・MELCHIOR-1 などの番号付きの名前と、審議画面）。非公式と書いて公開する | MAGI と 3 人の名前は東方三博士の名前で、エヴァだけのものではない（https://en.wikipedia.org/wiki/Biblical_Magi ）。番号と審議画面は劇中に寄せたもので、ガイドラインの項目 2 が公開を認めるのは動画・静止画・小説を SNS や投稿サービスに出す場合。Web アプリは挙がっていないので、権利者から公開の停止を求められる可能性を受け入れる |
| 公開の仕方 | plan-b-map と同じく、main への push で GitHub Actions が検査し、通れば本番に出す。本番に出たかを確かめるコマンドも作る | 手作業の公開より検査の漏れが無い |
| 紹介文 | 採決の画面と同じページの下に置く。共有カード（OGP）・robots.txt・sitemap.xml も用意する | 画面が 1 つで、静的に書き出すので、plan-b-map のように入口を分けなくてよい |
| 後回し | Dependabot の更新の自動マージ | 公開が安定してから足せる |
| URL | まずは無料のサブドメイン（workers.dev） | 独自ドメインはあとから足せる |
| 手元の AI | CLI・動作確認・較正は Gemini のまま。Workers AI の採点役は、比べるために動作確認にだけ残す | AI を選び直すときに同じ物差しで比べられる |
| ボット対策 | 最初は入れない。困ったら Cloudflare Turnstile を足す | 費用の危険は上限と前払いで抑えられる。IP を変えた呼び出しで、その日ほかの人が使えなくなることは受け入れる |
| 議案の保存 | 保存しない。ログは回数・エラーの種別・ステータスだけ | 個人的な内容を預からない |
| 注意書き | 送り先は「Google の Gemini API」 | 送り先を正しく知らせる |

## アシスタントが仮定したこと（違えば直す）

| 論点 | 仮定 | 理由 |
| --- | --- | --- |
| 1 日の区切り | 日本時間の 0 時 | 日本語のサイトなので、利用者に分かりやすい |
| IP の持ち方 | そのまま残さず、運営者だけが知る値を混ぜたハッシュにし、日本時間の日付と組にして数え、日が替わったら消す | 「議案を保存しない」と同じく、利用者の情報を残さない |
| 採点に失敗した回 | 1 回と数え、戻さない | 失敗した回にも費用がかかりうる |
| 議案の長さ | 200 文字まで | 1 文で書く決まりに足りる長さで、1 採決の費用の上振れを抑える |
| 非公式の表記 | 「個人が作った非公式のファン作品です。株式会社カラーおよび『エヴァンゲリオン』シリーズの権利者とは関係ありません」。連絡先は GitHub の Issues | 権利者と利用者の連絡先が要る |
| 共有カードの画像 | 今の審議画面 | 画面を変えないため |
| アカウントと Worker 名 | plan-b-map と同じ Cloudflare アカウントに `magi` で作る | アカウントを増やさない |

不変条件: 費用の上限は前払いで守る。Google の前払いの**自動チャージを切り**、残高が尽きたら止まるようにする（https://ai.google.dev/gemini-api/docs/billing ）。Cloudflare は Workers Free のまま使う。

採らなかった案:

| 案 | 採らなかった理由 |
| --- | --- |
| Vercel の Hobby | 広告を載せると不可（https://vercel.com/docs/limits/fair-use-guidelines ）。広告をやめた今は使えるが、plan-b-map と同じ Cloudflare にまとめるほうが、管理する先が増えない |
| Google Cloud Run | 今の Node のサーバーをそのまま動かせる（タイムアウトは最大 60 分、https://docs.cloud.google.com/run/docs/configuring/request-timeout ）が、画面と別の置き場所になる。同じ API が Workers でも動くことを手元で確かめた |
| Gemini の無料枠 | モデルごとに 1 日 20 リクエスト（1 採決で 3 回使う）。入力が製品の改善に使われ、欧州（EEA・スイス・英国）の利用者には有料サービスしか提供できない（https://ai.google.dev/gemini-api/terms ） |
| Workers AI の gemma-4 など 6 モデル | 動作確認の合格の線に届かない（[gemma-trial.md](gemma-trial.md)） |
| Gemini の Flash-Lite | 費用は 1/10 以下だが、合格したのは 4 件中 1 件（[gemma-trial.md](gemma-trial.md)） |
| 自前で動かすオープンモデル | CPU だけの無料の VM では、1 回に数十秒かかる見込み（調査のサブエージェントの試算。公式の計測値は見つからなかった） |

## 手順

1. **採点の AI を選ぶ**: 済み（[gemma-trial.md](gemma-trial.md)）
2. **公開サイトを手元で作り、確かめる**: 済み（[site-spec.md](site-spec.md)）
3. **初回の公開**: 済み（2026-12-26）。次の順に行った
   1. Worker の秘密の値（`GEMINI_API_KEY`・`IP_HASH_SECRET`）を Cloudflare に置く
   2. GitHub の Secrets（`CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`）と Variables（`SITE_URL`）を登録する
   3. main に push し、`pnpm wait-deploy` で本番に出たことを確かめる
   4. 下の「公開してから確かめること」を行う

## 完了条件

手元の Worker（`pnpm site`）で確かめたもの:

- [x] 画面から送った議案が、本物の Gemini で採決されて表示される（gemini-3.8-flash、約 9 秒）
- [x] 同じ IP の 4 回目と、サイト全体の 11 回目が「今日の採決は終了」（429）になる
- [x] エラーを起こしても、ログに議案の文と IP が出ない。回数の記録にも IP が残らない
- [x] 紹介文・非公式の表記・注意書き・共有カード・robots.txt・sitemap.xml が出る
- [x] PC（1200px）とスマホ（390px）の幅で横にはみ出さず、コンソールにエラーが出ない
- [x] `.scratch/api/spec.md` の R7・R11〜R13・R17〜R19 を、手元と公開サイトの違いに合わせて書き直した

公開してから確かめること:

- [x] 公開した URL で採決できる
- [x] main への push で検査が走り、通ると本番に出る（検査が落ちたときに止まることは、手順の並びで決まり、実際には試していない）
- [x] 共有カードの画像の URL が、公開先の URL になっている
- [x] Cloudflare のログに、議案と IP が出ない（採決と 429 のとき Worker のログ出力は 0 件。呼び出しごとの自動の記録は設定で切ってある）
- [ ] CPU 時間が Workers Free の上限（1 回 10 ミリ秒、https://developers.cloudflare.com/workers/platform/limits/ ）に余裕を持って収まる。**未達**: SDK をやめる前は 1 採決 14 ミリ秒（2 回）、やめた後は 10 ミリ秒（1 回、公開した直後の最初の採決）で、余裕が無い。採決しない 429 の応答は 1〜6 ミリ秒だが、起動直後と見られる 1 回は 13 ミリ秒だった。打ち切られた呼び出しは、測った範囲では 0 件。測るには `wrangler tail magi --format json` の `cpuTime` を見る。`outcome` が `exceededCpu` になったら、さらに軽くするか Workers Paid にする
- [x] Cloudflare のアカウントが Workers Free である（ダッシュボードの Workers plans で確かめた）
- [x] Google AI Studio の自動チャージが切れている（2026-12-26 に課金の画面で「オートチャージ: オフ」を確かめた）

## ユーザーが用意するもの

- Google AI Studio の前払いのクレジットと、自動チャージを切った状態
- Workers に公開できる Cloudflare の API トークンとアカウント ID
