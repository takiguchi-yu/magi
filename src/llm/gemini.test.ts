import assert from "node:assert/strict";
import { test } from "node:test";
import { InvalidUnitReport } from "../schema.ts";
import { UNITS } from "../units.ts";
import { createGeminiScorer, GENERATION_CONFIG, MODEL, type Generate } from "./gemini.ts";

const ok = JSON.stringify({ score: 2, reasoning: "理由", condition: "" });
const rateLimited = Object.assign(new Error("Too Many Requests"), { status: 429 });

/** 呼ばれるたびに responses を先頭から 1 つずつ返す（Error なら投げる）偽の Gemini。 */
function fakeGenerate(responses: (string | Error)[]): Generate & { calls: number } {
  const fn = async () => {
    fn.calls++;
    const next = responses.shift();
    if (next === undefined) throw new Error("想定より多く呼ばれた");
    if (next instanceof Error) throw next;
    return { text: next };
  };
  fn.calls = 0;
  return fn;
}

test("生成設定は 1 か所の定数を使い、ユニットごとの指示文を付ける", async () => {
  let captured: Parameters<Generate>[0] | undefined;
  const scorer = createGeminiScorer({
    generate: async (request) => {
      captured = request;
      return { text: ok };
    },
  });
  await scorer(UNITS[0]!, "議案文");
  assert.equal(captured?.model, MODEL);
  assert.equal(captured?.contents, "議案: 議案文");
  assert.equal(captured?.config.responseJsonSchema, GENERATION_CONFIG.responseJsonSchema);
  assert.match(captured?.config.systemInstruction ?? "", /ユニット「LOGIC」/);
});

test("R10: 429 なら待ち時間を倍にしながら再送する", async () => {
  const delays: number[] = [];
  const generate = fakeGenerate([rateLimited, rateLimited, ok]);
  const scorer = createGeminiScorer({ generate, baseDelayMs: 100, sleep: async (ms) => void delays.push(ms) });
  const report = await scorer(UNITS[0]!, "議案");
  assert.equal(report.score, 2);
  assert.deepEqual(delays, [100, 200]);
});

test("R10: 5 回再送しても 429 なら、そのエラーを投げる", async () => {
  const generate = fakeGenerate(Array.from({ length: 6 }, () => rateLimited));
  const scorer = createGeminiScorer({ generate, sleep: async () => {} });
  await assert.rejects(scorer(UNITS[0]!, "議案"), { status: 429 });
  assert.equal(generate.calls, 6);
});

test("R10: 429 以外のエラーは再送しない", async () => {
  const generate = fakeGenerate([new Error("500")]);
  const scorer = createGeminiScorer({ generate, sleep: async () => {} });
  await assert.rejects(scorer(UNITS[0]!, "議案"), /500/);
  assert.equal(generate.calls, 1);
});

test("R11: 出力が不正なら 1 回だけ取り直す", async () => {
  const generate = fakeGenerate([JSON.stringify({ score: 9, reasoning: "理由", condition: "" }), ok]);
  const report = await createGeminiScorer({ generate })(UNITS[0]!, "議案");
  assert.equal(report.score, 2);
  assert.equal(generate.calls, 2);
});

test("R11: 取り直しても不正なら InvalidUnitReport を投げる", async () => {
  const generate = fakeGenerate(["JSON ではない", "これも違う"]);
  await assert.rejects(createGeminiScorer({ generate })(UNITS[0]!, "議案"), InvalidUnitReport);
  assert.equal(generate.calls, 2);
});
