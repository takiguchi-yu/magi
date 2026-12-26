import assert from "node:assert/strict";
import { test } from "node:test";

import { QuotaExhausted, InvalidUnitReport, UNITS } from "@magi/core";

import {
  createGeminiScorer,
  GENERATION_CONFIG,
  geminiGenerate,
  MODELS,
  type Generate,
} from "./gemini.ts";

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
  assert.equal(captured?.model, MODELS[0]);
  assert.equal(captured?.contents, "議案: 議案文");
  assert.equal(captured?.config.responseJsonSchema, GENERATION_CONFIG.responseJsonSchema);
  assert.match(captured?.config.systemInstruction ?? "", /ユニット「LOGIC」/);
});

test("R10: 429 なら待ち時間を倍にしながら再送する", async () => {
  const delays: number[] = [];
  const generate = fakeGenerate([rateLimited, rateLimited, ok]);
  const scorer = createGeminiScorer({
    generate,
    baseDelayMs: 100,
    sleep: async (ms) => void delays.push(ms),
  });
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
  const generate = fakeGenerate([
    JSON.stringify({ score: 9, reasoning: "理由", condition: "" }),
    ok,
  ]);
  const report = await createGeminiScorer({ generate })(UNITS[0]!, "議案");
  assert.equal(report.score, 2);
  assert.equal(generate.calls, 2);
});

test("R11: 取り直しても不正なら InvalidUnitReport を投げる", async () => {
  const generate = fakeGenerate(["JSON ではない", "これも違う"]);
  await assert.rejects(createGeminiScorer({ generate })(UNITS[0]!, "議案"), InvalidUnitReport);
  assert.equal(generate.calls, 2);
});

const withRetryDelay = (status: number, seconds: number) =>
  Object.assign(
    new Error(`{"error":{"code":${status},"details":[{"retryDelay":"${seconds}s"}]}}`),
    { status },
  );

test("R10: 503（一時的な混雑）も再送する", async () => {
  const generate = fakeGenerate([Object.assign(new Error("high demand"), { status: 503 }), ok]);
  const report = await createGeminiScorer({ generate, sleep: async () => {} })(UNITS[0]!, "議案");
  assert.equal(report.score, 2);
  assert.equal(generate.calls, 2);
});

test("R10: サーバーが 60 秒以内の待ち時間を示したら、その時間だけ待って再送する", async () => {
  const delays: number[] = [];
  const generate = fakeGenerate([withRetryDelay(429, 3), ok]);
  await createGeminiScorer({ generate, sleep: async (ms) => void delays.push(ms) })(
    UNITS[0]!,
    "議案",
  );
  assert.deepEqual(delays, [3000]);
});

test("R26: サーバーが 60 秒を超える待ち時間を示したら、再送せずに QuotaExhausted を投げる", async () => {
  const generate = fakeGenerate([withRetryDelay(429, 28600)]);
  const scorer = createGeminiScorer({
    generate,
    models: ["m1"],
    sleep: async () => assert.fail("待ってはいけない"),
    now: () => 0, // 待ち時間を完全一致で確かめるため、時刻を固定する
  });
  await assert.rejects(scorer(UNITS[0]!, "議案"), (error: unknown) => {
    assert.ok(error instanceof QuotaExhausted);
    assert.equal(error.retryAfterMs, 28_600_000);
    return true;
  });
  assert.equal(generate.calls, 1);
});

/** モデルごとに応答を返す偽の Gemini。呼ばれたモデルの順も記録する。 */
function perModel(responses: Record<string, (string | Error)[]>): Generate & { models: string[] } {
  const fn = async (request: Parameters<Generate>[0]) => {
    fn.models.push(request.model);
    const next = responses[request.model]?.shift();
    if (next === undefined) throw new Error(`${request.model} が想定より多く呼ばれた`);
    if (next instanceof Error) throw next;
    return { text: next };
  };
  fn.models = [] as string[];
  return fn;
}

test("R28: 上限に達したモデルは以後呼ばず、次のモデルで採点する", async () => {
  const generate = perModel({ a: [withRetryDelay(429, 28600)], b: [ok, ok] });
  const scorer = createGeminiScorer({ generate, models: ["a", "b", "c"], sleep: async () => {} });
  await scorer(UNITS[0]!, "議案");
  await scorer(UNITS[1]!, "議案");
  assert.deepEqual(generate.models, ["a", "b", "b"]);
});

test("R29: すべてのモデルが上限なら QuotaExhausted を投げる", async () => {
  const generate = perModel({ a: [withRetryDelay(429, 600)], b: [withRetryDelay(429, 300)] });
  const scorer = createGeminiScorer({
    generate,
    models: ["a", "b"],
    sleep: async () => {},
    now: () => 0,
  });
  await assert.rejects(scorer(UNITS[0]!, "議案"), (error: unknown) => {
    assert.ok(error instanceof QuotaExhausted);
    assert.equal(error.retryAfterMs, 300_000);
    assert.match(error.message, /すべてのモデル（a・b）が使えない.*5 分後/);
    return true;
  });
});

test("R28: 上限以外のエラーでは次のモデルに移らない", async () => {
  const generate = perModel({ a: [new Error("500")], b: [ok] });
  await assert.rejects(
    createGeminiScorer({ generate, models: ["a", "b"] })(UNITS[0]!, "議案"),
    /500/,
  );
  assert.deepEqual(generate.models, ["a"]);
});

test("R30: 採点したモデル名を採点結果に残す", async () => {
  const generate = perModel({ a: [withRetryDelay(429, 28600)], b: [ok] });
  const report = await createGeminiScorer({ generate, models: ["a", "b"], sleep: async () => {} })(
    UNITS[0]!,
    "議案",
  );
  assert.equal(report.model, "b");
});

test("R26: 402（前払いクレジット切れ）は再送せずに QuotaExhausted を投げ、全モデルなら請求設定を案内する", async () => {
  const credits = () =>
    Object.assign(new Error("Your prepayment credits are depleted"), { status: 402 });
  const generate = perModel({ a: [credits()], b: [credits()] });
  const scorer = createGeminiScorer({
    generate,
    models: ["a", "b"],
    sleep: async () => assert.fail("待ってはいけない"),
  });
  await assert.rejects(scorer(UNITS[0]!, "議案"), (error: unknown) => {
    assert.ok(error instanceof QuotaExhausted);
    assert.equal(error.retryAfterMs, Number.POSITIVE_INFINITY);
    assert.match(error.message, /請求設定かクレジット/);
    return true;
  });
  assert.deepEqual(generate.models, ["a", "b"]);
});

test("R28: 待ち時間が過ぎたモデルは、また先に試す", async () => {
  let clock = 0;
  const generate = perModel({ a: [withRetryDelay(429, 120), ok], b: [ok] });
  const scorer = createGeminiScorer({
    generate,
    models: ["a", "b"],
    sleep: async () => {},
    now: () => clock,
  });
  await scorer(UNITS[0]!, "議案"); // a は 120 秒使えない → b
  clock = 121_000;
  await scorer(UNITS[0]!, "議案"); // 待ち時間が過ぎたので a に戻る
  assert.deepEqual(generate.models, ["a", "b", "a"]);
});

const request = {
  model: "gemini-3.8-flash",
  contents: "議案: 議案文",
  config: { ...GENERATION_CONFIG, systemInstruction: "指示文" },
};

test("REST: 鍵はヘッダーで渡し、指示文・議案・生成設定を送って、思考以外の文をつなげて返す", async () => {
  let sent: { url: string; headers: Record<string, string>; body: string } | undefined;
  const generate = geminiGenerate("key", async (url, { headers, body }) => {
    sent = { url, headers, body };
    const parts = [{ text: "考え中", thought: true }, { text: "{" }, { text: "}" }];
    return Response.json({ candidates: [{ content: { parts } }] });
  });
  assert.deepEqual(await generate(request), { text: "{}" });
  assert.equal(
    sent?.url,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
  );
  assert.equal(sent?.headers["x-goog-api-key"], "key");
  assert.deepEqual(JSON.parse(sent?.body ?? ""), {
    systemInstruction: { parts: [{ text: "指示文" }] },
    contents: [{ role: "user", parts: [{ text: "議案: 議案文" }] }],
    generationConfig: GENERATION_CONFIG,
  });
});

test("REST: 失敗の応答はステータスを持つエラーにし、本文の待ち時間（R26）を採点役が読める", async () => {
  const body = { error: { code: 429, details: [{ retryDelay: "28600s" }] } };
  const generate = geminiGenerate("key", async () => Response.json(body, { status: 429 }));
  await assert.rejects(generate(request), { name: "GeminiApiError", status: 429 });
  const scorer = createGeminiScorer({ generate, models: ["gemini-3.8-flash"] });
  await assert.rejects(scorer(UNITS[0]!, "議案"), QuotaExhausted);
});

test("REST: 候補の無い応答は空の文にする（採点役が取り直す）", async () => {
  const generate = geminiGenerate("key", async () => Response.json({ candidates: [] }));
  assert.deepEqual(await generate(request), { text: "" });
});
