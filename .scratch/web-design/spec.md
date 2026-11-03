# 画面のデザイン（MAGI の審議画面）

ユーザーが示した劇中の MAGI の審議画面（3 枚の判定パネルと中央の MAGI）の構図と配色に、画面（`apps/web`）を寄せる。見出しと判定の語は劇中の画面に合わせ、飾りの値（左右の欄・左上の枠）は MAGI の実際の値に置き換える。

**Status:** 実装済み
**Blocked by:** なし

## 決めたこと（Claude）

- CSS は Next.js 標準の CSS Modules と CSS 変数で書く（Tailwind は入れていない。斜めに切った形など独自の図形が多い）
- フォントは端末にある最も太い明朝体（ヒラギノ明朝は W6 まで）と細身のゴシック。ネットワークから読み込まない。劇中ほど太くはならない
- 見出し（`RESULT OF THE DELIBERATION`・`MOTION:`）と判定の語（承認・否定）は劇中の画面に合わせる。左右の欄と左上の枠の飾りの値は、採決規則・モデル・採点と閾値などの実際の値に置き換える

## 設計パス

| 概念 | 責務 | 置き場所 |
| --- | --- | --- |
| 審議の表示（3 枚のパネル・中央の MAGI・決議・左右の値） | 決議と状態からの見た目 | `apps/web/app/magi-board.tsx`（状態を持たない部品）と `magi-board.module.css` |
| フォームと送信 | 入力・送信・状態の遷移 | `apps/web/app/resolution-form.tsx` |
| 配色などの値 | 色・フォント | `apps/web/app/globals.css` の CSS 変数 |

## 要件

| ID | 要件 |
| --- | --- |
| D1 | `[ALWAYS]` 画面は BALTHASAR-2 を上、CASPER-3 を左下、MELCHIOR-1 を右下に置き、中央に MAGI を置く。 |
| D2 | `[WHEN]` 決議が出たとき、各パネルは賛成なら水色で「承認」、反対なら赤で「否定」を出す。 |
| D3 | `[WHILE]` 採決していない間、パネルは暗い色で「待機」を出す。 |
| D4 | `[WHILE]` 採決している間、パネルは「審議中」を点滅させる。動きを減らす設定の端末では点滅させない。 |
| D5 | `[ALWAYS]` 見出しに決議（可決・否決、採決前は待機、採決中は審議中）を出し、左右に採決規則・モデル・各ユニットの採点と閾値を出す。 |
| D6 | `[ALWAYS]` 各パネルは、表示名・判定・採点を読み上げ用のラベルに持つ。 |
| D7 | `[ALWAYS]` 狭い画面では、左右の値をパネルの下に回す。 |
| D8 | `[KEEP]` `.scratch/api/spec.md` の R14〜R17（決議・理由・付帯条件の表示、送信中の表示、エラーの表示、注意の表示）は引き続き満たす。 |
| D9 | `[IF]` 採決が失敗したら、パネルは「待機」に戻し、エラーの内容はフォームの下に出す。 |

## 完了条件

確かめ方は 2 つ。幅 1280px と幅 390px の iframe は Chrome で見た。動きを減らす設定は、ヘッドレスの Chrome を DevTools Protocol で動かして見た。どちらも `fetch` を差し替えて架空の決議を返させ、Gemini は呼んでいない。

- [x] D1・D2・D3・D5: 採決前・採決中・決議後（可決・否決）の画面を、示された画像と見比べた（幅 1280px）
- [x] D4: 採決中のパネルの `animationName` は、通常は `deliberate` で、`prefers-reduced-motion: reduce` では `none` になる（`Emulation.setEmulatedMedia`）
- [x] D6: `aria-label` は、採決前は「BALTHASAR-2: 待機」、採決中は「…: 審議中」、決議後は「CASPER-3: 否定（採点 -2）」の形になる
- [x] D7: 幅 390px の iframe で `scrollWidth` 386 = `innerWidth` 386。左右の値は 3 枚の下に回る
- [x] D8: 決議の詳細・送信中のボタン・エラーの `detail`・注意書きを、幅 390px の iframe で見た
- [x] D9: 502（problem+json）を返させると、パネルは「待機」に戻り、`detail` がフォームの下の `role="alert"` に出る
- [x] `pnpm typecheck`・`pnpm lint`・`pnpm format:check` が通る。`pnpm test` は 90 件すべて通る

## 図の座標

3 枚は縦横比を固定した図（幅 100 × 高さ 90）に置き、幅に合わせて丸ごと縮める。座標は `magi-board.module.css` の `.triad` の注記と、`magi-board.tsx` の `svg` の連結の帯で同じ値を使う。片方を変えたら、もう片方も直す。

## README の画像の撮り直し

README のヒーローイメージ（`docs/images/magi-screen.png`）は、[capture-hero.mjs](capture-hero.mjs) で撮る。`fetch` を差し替えて例の決議を返させるので、Gemini は呼ばない。画面の見た目を変えたら撮り直す。

1. 画面を起動する: `pnpm web`（http://localhost:3000）
2. Chrome をヘッドレスで起動する: `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9333 --user-data-dir="$(mktemp -d)" --hide-scrollbars about:blank`
3. 撮る: `node .scratch/web-design/capture-hero.mjs 9333 http://localhost:3000/ docs/images/magi-screen.png`

幅 1200px・倍率 2 で、可決の画面（BALTHASAR-2 と MELCHIOR-1 が承認、CASPER-3 が否定）と議案の入力欄までを撮る。左下の開発サーバーの印は消してから撮る。
