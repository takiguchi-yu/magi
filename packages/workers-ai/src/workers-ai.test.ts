import assert from "node:assert/strict";
import { test } from "node:test";

import { InvalidUnitReport, QuotaExhausted, UNIT_REPORT_JSON_SCHEMA, UNITS } from "@magi/core";

import {
  createWorkersAiScorer,
  MODEL,
  type Run,
  type RunOutput,
  type Usage,
} from "./workers-ai.ts";

const unit = UNITS[0]!;
const usage: Usage = { prompt_tokens: 400, completion_tokens: 100, neurons: 7.5 };
const output = (content: string | null): RunOutput => ({
  choices: [{ message: { content }, finish_reason: "stop" }],
  usage,
});
const ok = output(JSON.stringify({ score: 2, reasoning: "理由", condition: "" }));
const capacity = () => new Error("3040: Capacity temporarily exceeded, please try again.");
const quota = () => new Error("3036: You have used up your daily free allocation");

/** 呼ばれるたびに responses を先頭から 1 つずつ返す（Error なら投げる）偽の Workers AI。 */
function fakeRun(responses: (RunOutput | Error)[]): Run & { calls: Parameters<Run>[] } {
  const fn = async (...args: Parameters<Run>) => {
    fn.calls.push(args);
    const next = responses.shift();
    if (next === undefined) throw new Error("想定より多く呼ばれた");
    if (next instanceof Error) throw next;
    return next;
  };
  fn.calls = [] as Parameters<Run>[];
  return fn;
}

test("R1: 指示文を system、議案を user にし、スキーマを付けて送る", async () => {
  const run = fakeRun([ok]);
  await createWorkersAiScorer({ run })(unit, "議案文");
  const [model, input] = run.calls[0]!;
  assert.equal(model, MODEL);
  assert.deepEqual(
    input.messages.map((m) => m.role),
    ["system", "user"],
  );
  assert.match(input.messages[0]!.content, /ユニット「LOGIC」/);
  assert.equal(input.messages[1]!.content, "議案: 議案文");
  assert.equal(input.response_format.type, "json_schema");
  assert.equal(input.response_format.json_schema.schema, UNIT_REPORT_JSON_SCHEMA);
  assert.equal(input.chat_template_kwargs.enable_thinking, false);
});

test("R2: 採点にモデル名を付けて返す", async () => {
  const report = await createWorkersAiScorer({ run: fakeRun([ok]) })(unit, "議案");
  assert.deepEqual(report, { score: 2, reasoning: "理由", condition: null, model: MODEL });
});

test("R3: 無料枠の使い切り（3036）は再送せず、UTC 0 時までの QuotaExhausted を投げる", async () => {
  const run = fakeRun([quota()]);
  const scorer = createWorkersAiScorer({
    run,
    sleep: async () => assert.fail("待ってはいけない"),
    now: () => Date.parse("2026-12-26T21:00:00Z"),
  });
  await assert.rejects(scorer(unit, "議案"), (error: unknown) => {
    assert.ok(error instanceof QuotaExhausted);
    assert.equal(error.retryAfterMs, 3 * 60 * 60 * 1000);
    return true;
  });
  assert.equal(run.calls.length, 1);
});

test("R4: 混雑（3040）なら、待ち時間を倍にしながら再送する", async () => {
  const delays: number[] = [];
  const run = fakeRun([capacity(), capacity(), ok]);
  const scorer = createWorkersAiScorer({
    run,
    baseDelayMs: 100,
    sleep: async (ms) => void delays.push(ms),
  });
  assert.equal((await scorer(unit, "議案")).score, 2);
  assert.deepEqual(delays, [100, 200]);
});

test("R5: 5 回再送しても混雑のままなら、そのエラーを投げる", async () => {
  const run = fakeRun(Array.from({ length: 6 }, capacity));
  const scorer = createWorkersAiScorer({ run, sleep: async () => {} });
  await assert.rejects(scorer(unit, "議案"), /^Error: 3040/);
  assert.equal(run.calls.length, 6);
});

test("R6: 出力が不正か、JSON Mode を満たせないエラーなら、1 回だけ取り直す", async () => {
  const jsonMode = new Error("JSON Mode couldn't be met");
  for (const bad of [output("JSON ではない"), output(null), jsonMode]) {
    const run = fakeRun([bad, ok]);
    assert.equal((await createWorkersAiScorer({ run })(unit, "議案")).score, 2);
    assert.equal(run.calls.length, 2);
  }
});

test("R7: 取り直しても不正なら InvalidUnitReport を投げる", async () => {
  const run = fakeRun([output("違う"), output("これも違う")]);
  await assert.rejects(createWorkersAiScorer({ run })(unit, "議案"), InvalidUnitReport);
  assert.equal(run.calls.length, 2);
});

test("R8: それ以外のエラーは再送しない", async () => {
  const run = fakeRun([new Error("5007: No such model")]);
  await assert.rejects(createWorkersAiScorer({ run })(unit, "議案"), /5007/);
  assert.equal(run.calls.length, 1);
});

test("R9: 取り直した分も含めて、応答ごとの使用量を渡す", async () => {
  const seen: Usage[] = [];
  const run = fakeRun([output("違う"), ok]);
  await createWorkersAiScorer({ run, onUsage: (u) => seen.push(u) })(unit, "議案");
  assert.deepEqual(seen, [usage, usage]);
});
