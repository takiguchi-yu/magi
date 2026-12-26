// 公開サイトと同じ Worker を手元で動かす（pnpm site）。先に画面の書き出し（pnpm build）が要る。
// リポジトリ直下の .env の GEMINI_API_KEY を環境変数で渡し、IP のハッシュには手元用の値を使う。

import { spawn } from "node:child_process";

import { loadDotEnv } from "@magi/env";

loadDotEnv();
const child = spawn("wrangler", ["dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { IP_HASH_SECRET: "local", ...process.env },
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
