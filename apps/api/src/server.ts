// API のサーバーの起動。.env の読み込み、API キーとポートの検査、待ち受けを行う。
// 仕様は .scratch/api/spec.md（R11・R12・R18）。

import { serve } from "@hono/node-server";
import { loadDotEnv } from "@magi/env";
import { createGeminiScorer, geminiGenerate } from "@magi/gemini";

import { createApp } from "./app.ts";

export const DEFAULT_PORT = 8787;

type Env = Record<string, string | undefined>;

/** R11: 起動できない理由。起動できるなら undefined。 */
export function missingKeyMessage(env: Env): string | undefined {
  const key = env["GEMINI_API_KEY"];
  return key === undefined || key === ""
    ? "環境変数 GEMINI_API_KEY がありません。リポジトリ直下の .env か環境変数に設定してください。"
    : undefined;
}

/** R12・R18: 待ち受けるポート。MAGI_API_PORT が 1〜65535 の整数でなければ Error を投げる。 */
export function resolvePort(env: Env): number {
  const raw = env["MAGI_API_PORT"];
  if (raw === undefined || raw === "") return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`MAGI_API_PORT は 1〜65535 の整数にしてください: ${raw}`);
  }
  return port;
}

if (import.meta.main) {
  loadDotEnv();
  const message = missingKeyMessage(process.env);
  if (message !== undefined) {
    console.error(message);
    process.exit(1);
  }
  let port: number;
  try {
    port = resolvePort(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const scorer = createGeminiScorer({ generate: geminiGenerate(process.env["GEMINI_API_KEY"]!) });
  // 手元だけで動くので、原因を追えるようにエラーの中身をそのまま出す（site-spec の R9）
  const app = createApp({ scorer, logError: (error) => console.error(error) });
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`MAGI API: http://localhost:${info.port}`);
  });
}
