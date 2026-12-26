// 動作確認で使う採点役を名前から組み立てる。仕様は .scratch/launch/spec.md（R10〜R12）。

import { fileURLToPath } from "node:url";

import type { Scorer } from "@magi/core";
import { createGeminiScorer, geminiGenerate } from "@magi/gemini";
import {
  createWorkersAiScorer,
  FREE_NEURONS_PER_DAY,
  type Run,
  type Usage,
} from "@magi/workers-ai";

type Env = Record<string, string | undefined>;

export interface SelectedScorer {
  scorer: Scorer;
  /** 使用量の報告。使用量を取れない採点役では空文字列。 */
  usageReport: () => string;
  /** 使い終わったら呼ぶ。 */
  dispose: () => Promise<void>;
}

/** 採点（ユニット 1 つぶん）ごとの使用量から、1 採決（3 採点）の消費と 1 日の採決数を出す。 */
export function formatUsage(usages: readonly Usage[]): string {
  const neurons = usages.reduce((total, usage) => total + (usage.neurons ?? 0), 0);
  if (neurons === 0) return "使用量: 応答に付いていない";
  const perVote = (neurons / usages.length) * 3;
  return (
    `使用量: ${usages.length} 応答で ${neurons.toFixed(1)} neurons。` +
    `1 採決（3 応答）あたり ${perVote.toFixed(1)}、無料枠で 1 日 約 ${Math.floor(FREE_NEURONS_PER_DAY / perVote)} 採決`
  );
}

/** Workers AI の binding を、手元の Node から wrangler のログインで呼ぶ。 */
async function selectWorkersAi(): Promise<SelectedScorer> {
  const { getPlatformProxy } = await import("wrangler"); // Gemini を使うときに読み込まない
  const { env, dispose } = await getPlatformProxy<{ AI: { run: Run } }>({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
  });
  const usages: Usage[] = [];
  const scorer = createWorkersAiScorer({
    run: (model, input) => env.AI.run(model, input),
    onUsage: (usage) => usages.push(usage),
  });
  return { scorer, usageReport: () => formatUsage(usages), dispose };
}

/** R10〜R12: 名前が不正か、要る環境変数が無ければ Error を投げる。 */
export async function selectScorer(name: string, env: Env): Promise<SelectedScorer> {
  if (name === "workers-ai") return selectWorkersAi();
  if (name !== "gemini") {
    throw new Error(`採点役 ${name} はありません。gemini か workers-ai を指定してください`);
  }
  const apiKey = env["GEMINI_API_KEY"];
  if (apiKey === undefined || apiKey === "") {
    throw new Error(
      "環境変数 GEMINI_API_KEY がありません。リポジトリ直下の .env か環境変数に設定してください。\n" +
        "シェルに空の GEMINI_API_KEY があると .env より優先されます（unset GEMINI_API_KEY で外せます）。",
    );
  }
  return {
    scorer: createGeminiScorer({ generate: geminiGenerate(apiKey) }),
    usageReport: () => "",
    dispose: async () => {},
  };
}
