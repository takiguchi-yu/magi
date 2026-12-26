import assert from "node:assert/strict";
import { test } from "node:test";

import { formatUsage, selectScorer } from "./scorer.ts";

test("R10: 1 採決あたりの neurons と 1 日の採決数を出す", () => {
  // 1 採決 = 7.5 × 3 = 22.5、10,000 / 22.5 = 444.4
  const text = formatUsage([{ prompt_tokens: 500, completion_tokens: 100, neurons: 7.5 }]);
  assert.match(text, /1 採決（3 応答）あたり 22\.5、無料枠で 1 日 約 444 採決/);
});

test("R11: Gemini は API キーだけで組み立てられ、使用量は報告しない", async () => {
  const selected = await selectScorer("gemini", { GEMINI_API_KEY: "key" });
  assert.equal(selected.usageReport(), "");
});

test("R12: 環境変数が無い・名前が不正なら、理由の分かるエラーを投げる", async () => {
  await assert.rejects(selectScorer("gemini", {}), /GEMINI_API_KEY/);
  await assert.rejects(selectScorer("gpt", {}), /gpt/);
});
