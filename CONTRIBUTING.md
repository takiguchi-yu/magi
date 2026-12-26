# 開発ガイド

MAGI を開発する人向けの手引きです。使い方は [README.md](README.md) にあります。

## 仕組み

各ユニットは、自分の価値軸が現状維持と比べてどれだけ良くなるかを −5〜+5 の整数で採点します。採点が閾値（初期値 +1）以上なら賛成で、決議は過半数（`--unanimous` なら全会一致）で決まります。賛否は LLM に言わせず、コードが採点と閾値から決めます。

| ユニット | 採点する価値軸 |
| --- | --- |
| LOGIC（MELCHIOR-1） | 費用・時間・労力に対する成果、行動の直接の結果としての効率・性能 |
| GUARDIAN（BALTHASAR-2） | 失敗・損失・危険、やり直しや撤退のしやすさ、長く続く負担（維持・手入れ・後始末）、当事者の心身の消耗 |
| VISIONARY（CASPER-3） | 当事者の熱量・好奇心、影響を受ける人の体験、独自性、停滞の打破 |

| 文書 | 中身 |
| --- | --- |
| [docs/concept.md](docs/concept.md) | コンセプト（元にしたエヴァンゲリオンの MAGI System、受け継いだもの・変えたもの、設計の原則） |
| [docs/architecture/](docs/architecture/) | 設計。[システム構成](docs/architecture/system.md)、[パッケージとファイルの依存](docs/architecture/packages.md)、[型（クラス図）](docs/architecture/types.md)、[採決の流れ](docs/architecture/voting-flow.md)、[採点役の再送とモデルの切り替え](docs/architecture/scorer-retry.md)、[評価の仕組み（動作確認と較正）](docs/architecture/evaluation.md) |
| [GLOSSARY.md](GLOSSARY.md) | 用語（議案・判定・決議・付帯条件など） |
| [docs/adr/](docs/adr/) | 戻しにくい判断とその理由（採点と判定を分けた理由など） |
| [.scratch/phase1/](.scratch/phase1/) | 仕様（要件 R1〜）と作業の記録（動作確認・較正） |

## 構成

pnpm workspaces のモノレポ。`packages/` は共有するもの、`apps/` は実行するもの。

| パッケージ | 場所 | 中身 |
| --- | --- | --- |
| `@magi/core` | `packages/core` | 型・判定・採決・ユニットの定義。外部に依存しない（画面・CLI・評価から使う） |
| `@magi/gemini` | `packages/gemini` | Gemini による採点役（`@google/genai`） |
| `@magi/workers-ai` | `packages/workers-ai` | Cloudflare Workers AI（gemma-4）による採点役。今は動作確認だけが使う。仕様は `.scratch/launch/spec.md` |
| `@magi/env` | `packages/env` | リポジトリ直下の `.env` を読む（CLI・評価・API が使う） |
| `@magi/cli` | `apps/cli` | CLI |
| `@magi/eval` | `apps/eval` | 動作確認と較正。議案は `apps/eval/cases/` |
| `@magi/site` | `apps/site` | 公開サイト（Cloudflare Workers）。書き出した画面と API を 1 つの Worker から配り、1 日の回数を数える。仕様は `.scratch/launch/site-spec.md` |
| `@magi/api` | `apps/api` | API（Hono）。CLI と同じ採決を `POST /resolutions` で受ける。手元のサーバーと公開サイトの両方が使う。仕様は `.scratch/api/spec.md` |
| `@magi/web` | `apps/web` | 画面（Next.js）。MAGI の審議画面（3 枚の判定パネル）・議案の入力フォーム・紹介文。見た目の仕様は `.scratch/web-design/spec.md`。ビルドは静的な HTML に書き出す。開発サーバーだけが `/api/*` を API のサーバーへ転送する（Gemini は直接呼ばない） |

画面（`@magi/web`）を除くパッケージは `.ts` をそのまま公開し、ビルドの手順を持たない（Node はワークスペースのリンクを実体のパスに解決するので、`node_modules` の下の `.ts` を実行できない制限に当たらない）。画面は Next.js がビルドし、`@magi/core` は `next.config.ts` の `transpilePackages` で取り込む。依存の向きは [docs/architecture/packages.md](docs/architecture/packages.md)、型は [docs/architecture/types.md](docs/architecture/types.md) にある。

## 環境

- Node.js と pnpm は `.tool-versions` の版で開発・検証している。asdf なら `asdf plugin add nodejs`・`asdf plugin add pnpm` のあと `asdf install` で入る。pnpm の版は `package.json` の `packageManager` にも書いている
- API は `MAGI_API_PORT`（既定 8787）で待ち受ける。画面は `/api/*` を `MAGI_API_URL`（既定 `http://localhost:8787`）へ転送し、応答を 180 秒まで待つ
- `package.json` の `engines`（24.2.0 以上）は動く下限。`.ts` の直接実行と `import.meta.main` を使うため
- `.env` はリポジトリ直下のものを、実行したディレクトリによらず読み込む。同じ名前の環境変数がシェルにあれば、空の値でもそちらを優先する（`.env` を使うなら `unset GEMINI_API_KEY`）

## コマンド

どれもリポジトリ直下で実行する。

| コマンド | 内容 |
| --- | --- |
| `pnpm install` | 依存を入れる |
| `pnpm test` | 全パッケージの単体テスト（API を呼ばない） |
| `pnpm typecheck` | 型検査（画面は Next.js が作る型を `next typegen` で用意してから検査する） |
| `pnpm lint` | Oxlint（型情報を使うルールを含む）。警告も失敗として扱う。`pnpm lint:fix` で自動修正 |
| `pnpm format` | Oxfmt で整形する。`pnpm format:check` は確認だけ。Markdown は整形しない（表の列幅がそろえられて差分が読めなくなるため） |
| `pnpm dev` | API と画面の開発サーバーを一緒に立てる。画面は http://localhost:3000 |
| `pnpm api` | API の開発サーバー（`apps/api`、ファイルを変えると立て直す） |
| `pnpm web` | 画面の開発サーバー（`apps/web` の `next dev`） |
| `pnpm build` | 画面を `apps/web/out` に書き出す |
| `pnpm site` | 公開サイトと同じ Worker を手元で動かす（http://localhost:8787）。先に `pnpm build` が要る。Gemini を呼び、回数の上限も効く |
| `pnpm wait-deploy` | push したコミットが公開サイトに出るまで待つ |
| `pnpm magi` | CLI（`apps/cli`）。pnpm の実行行は標準エラーに出るので、`--json` の出力はそのまま他のコマンドに渡せる |
| `pnpm smoke` | 動作確認。`apps/eval/cases/smoke.json` の 4 件を 5 回ずつ採決し、予想の符号どおりかを数える。API は少なくとも 60 回呼ぶ（429 の再送と不正な出力の取り直しで増える）。終了コードは 0 が合格、1 が不合格、2 が実行失敗あり。`--scorer workers-ai` を付けると Gemini の代わりに Workers AI で採点し、使用量も出す（`wrangler login` が要る） |
| `pnpm calibrate` | 較正。`apps/eval/cases/calibration.json` の議案を 1 回ずつ採決し、ユニットごとの賛成率・予想との一致（κ）・ユニット間の相関・付帯条件の割合を出して、閾値を提案する。閾値は自動では変えない |

## Gemini API

- モデルは `gemini-3.8-flash` から使い、1 日の上限などで使えなくなったら `gemini-3.7-flash`、`gemini-3.6-flash` の順に切り替える。どのモデルが採点したかは結果に出る
- 無料枠の上限はモデルごとに 1 日 20 リクエスト（2026-11-02 の 429 の本文で確認）。動作確認は 1 回で 60 リクエスト以上呼ぶので、無料枠では 1 日で終わらない
- `gemini-3.7-flash` は[料金ページ](https://ai.google.dev/gemini-api/docs/pricing)の無料枠の一覧に載っていない
- 議案に個人情報・機密を書かない決まりは、有料（請求設定あり）で使う場合も続ける

## 決まりごと

- 手元の API には認証も回数の上限も無い（localhost で使う前提）。呼ばれるたびに Gemini を少なくとも 3 回呼んでクレジットを使うので、外から届く場所に置くときは、公開サイト（`apps/site`）のように回数の上限を付ける
- main への push は、そのまま公開サイトへの公開になる（`.github/workflows/deploy.yml`。検査が通ったときだけ）

- Oxlint・Oxfmt・oxlint-tsgolint は版を固定している（`^` を付けない）。Oxfmt は版ごとに整形の結果が少し変わるため。上げるときは、上げた後に `pnpm format` をかけ、整形の差分だけを別のコミットにする
- pnpm 12 は既定で、公開から 1 日経っていない版を入れない（`minimumReleaseAge`。リポジトリでは設定していないので既定が効く）。画面を作ったときは除外を足さず、Next.js を 16.4.3 にした。16.4.4 は 2026-11-02 10:49Z の公開で、2026-11-03 10:49Z 以降なら入れられる
- 依存の install スクリプトは、pnpm が承認か拒否を求める（決めないとインストールが止まる）。決めた結果は `pnpm-workspace.yaml` の `allowBuilds` にあり、理由はそのコメントに書いている
- 較正用の議案（`apps/eval/cases/calibration.json`）と採決の記録（`apps/eval/results/`）は git に入れない。記録は実行のたびに増え、較正の議案は実際の判断を含みうるため
