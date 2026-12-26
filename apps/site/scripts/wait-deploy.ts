// push したコミットが本番に出るまで待つ（pnpm wait-deploy）。
// GitHub Actions の Deploy の成功を待ち、本番の HTML の版（site-spec の R16）が、そのコミットになったことを確かめる。
// 配信の拠点ごとに切り替わり、しばらく新旧が混ざりうるので、続けて新しいものが返るまで待つ。

import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const IN_A_ROW = 10;
const run = (command: string, args: string[]): string =>
  execFileSync(command, args, { encoding: "utf8" }).trim();

async function findRun(sha: string): Promise<string> {
  const filter = ["--workflow", "Deploy", "--branch", "main", "--commit", sha, "--limit", "1"];
  for (let i = 0; i < 20; i++) {
    const id = run("gh", [
      "run",
      "list",
      ...filter,
      "--json",
      "databaseId",
      "--jq",
      ".[].databaseId",
    ]);
    if (id !== "") return id;
    await sleep(3000);
  }
  throw new Error(`${sha.slice(0, 7)} の Deploy が見つからない。push したかを確かめる`);
}

async function isServed(site: string, version: string): Promise<boolean> {
  try {
    const html = await (await fetch(site, { cache: "no-store" })).text();
    return html.includes(`<meta name="version" content="${version}"`);
  } catch {
    return false;
  }
}

try {
  const site = run("gh", ["variable", "get", "SITE_URL"]);
  const sha = run("git", ["rev-parse", "HEAD"]);
  const version = sha.slice(0, 7);
  const id = await findRun(sha);
  console.log(`Deploy ${id}（${version}）を待つ`);
  run("gh", ["run", "watch", id, "--exit-status", "--interval", "10"]);
  let count = 0;
  for (let i = 0; i < 120 && count < IN_A_ROW; i++) {
    count = (await isServed(site, version)) ? count + 1 : 0;
    await sleep(1000);
  }
  if (count < IN_A_ROW) throw new Error(`公開は成功したが、${site} に ${version} が安定して出ない`);
  console.log(`${site} に ${version} が出た`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
