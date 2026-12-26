import assert from "node:assert/strict";
import { test } from "node:test";

import { QuotaExhausted, type Scorer, type UnitId, UNITS } from "@magi/core";

import { type Admission, createApp } from "./app.ts";

const scores: Record<UnitId, number> = { LOGIC: 2, GUARDIAN: 1, VISIONARY: -1 };
const okScorer: Scorer = async (unit) => ({
  score: scores[unit.id],
  reasoning: `${unit.id} の理由`,
  condition: unit.id === "GUARDIAN" ? "切り戻し手順を用意する" : null,
  model: "gemini-test",
});

function post(scorer: Scorer, body: string, units = UNITS) {
  return createApp({ scorer, units }).request("/resolutions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

async function expectProblem(res: Response, status: number, title: RegExp) {
  assert.equal(res.status, status);
  assert.match(res.headers.get("content-type") ?? "", /application\/problem\+json/);
  const json = (await res.json()) as Record<string, unknown>;
  // R9: RFC 9457 の 4 つの項目がそろっている
  assert.deepEqual(Object.keys(json).sort(), ["detail", "status", "title", "type"]);
  assert.equal(json["status"], status);
  assert.match(String(json["title"]), title);
  return json;
}

test("R1: 議案を採決し、CLI の --json と同じ形の決議を 200 で返す（議案の前後の空白は落とす）", async () => {
  const res = await post(okScorer, JSON.stringify({ proposition: "  議案  " }));
  assert.equal(res.status, 200);
  const json = (await res.json()) as Record<string, unknown>;
  assert.equal(json["proposition"], "議案");
  assert.equal(json["voting_rule"], "MAJORITY");
  assert.equal(json["final_decision"], "PASSED");
  assert.deepEqual(json["user_conditions"], ["切り戻し手順を用意する"]);
  assert.equal((json["units"] as unknown[]).length, 3);
});

test("R2: unanimous が true なら全会一致、false なら過半数", async () => {
  const unanimous = (await (
    await post(okScorer, JSON.stringify({ proposition: "議案", unanimous: true }))
  ).json()) as Record<string, unknown>;
  assert.equal(unanimous["voting_rule"], "UNANIMOUS");
  assert.equal(unanimous["final_decision"], "REJECTED");
  const majority = (await (
    await post(okScorer, JSON.stringify({ proposition: "議案", unanimous: false }))
  ).json()) as Record<string, unknown>;
  assert.equal(majority["voting_rule"], "MAJORITY");
});

test("R3: 本文が JSON のオブジェクトでなければ 400", async () => {
  for (const body of ["{", "[]", '"議案"', "null"]) {
    await expectProblem(await post(okScorer, body), 400, /JSON のオブジェクトではない/);
  }
});

test("R4: 議案が無い・文字列でない・空白だけなら 400", async () => {
  for (const body of [{}, { proposition: 1 }, { proposition: "   " }]) {
    await expectProblem(await post(okScorer, JSON.stringify(body)), 400, /議案が空/);
  }
});

test("R5: unanimous が真偽値以外なら 400", async () => {
  await expectProblem(
    await post(okScorer, JSON.stringify({ proposition: "議案", unanimous: "yes" })),
    400,
    /unanimous が真偽値ではない/,
  );
});

test("R6: 上限で採点できなければ 503 と Retry-After（秒、切り上げ）", async () => {
  const limited: Scorer = async () => {
    throw new QuotaExhausted("上限", 120_500);
  };
  const res = await post(limited, JSON.stringify({ proposition: "議案" }));
  assert.equal(res.headers.get("retry-after"), "121");
  const json = await expectProblem(res, 503, /採点役が使えない/);
  // 生のエラー文（"上限"）ではなく、決まった文言とユニット名を返す
  assert.match(String(json["detail"]), /利用枠を使い切った/);
});

test("R6: 待ち時間が分からない上限（クレジット切れ）では Retry-After を付けない", async () => {
  const noCredit: Scorer = async () => {
    throw new QuotaExhausted("クレジット切れ", Number.POSITIVE_INFINITY);
  };
  const res = await post(noCredit, JSON.stringify({ proposition: "議案" }));
  assert.equal(res.headers.get("retry-after"), null);
  await expectProblem(res, 503, /採点役が使えない/);
});

test("R7: それ以外の採点の失敗は 502 で、detail には失敗したユニットだけを書き、生のエラー文は出さない", async () => {
  const failing: Scorer = async (unit) => {
    if (unit.id === "GUARDIAN") throw new Error("通信エラー project=123");
    return okScorer(unit, "議案");
  };
  const json = await expectProblem(
    await post(failing, JSON.stringify({ proposition: "議案" })),
    502,
    /採点に失敗した/,
  );
  assert.match(String(json["detail"]), /GUARDIAN/);
  assert.doesNotMatch(String(json["detail"]), /通信エラー|project=123/);
});

test("R8: 想定外のエラーは 500 で、エラーの中身を返さない", async () => {
  // 同じユニットを 2 つ渡すと、決議の集計（resolve）が想定外のエラーを投げる
  const duplicated = [UNITS[0]!, UNITS[0]!, UNITS[1]!];
  const json = await expectProblem(
    await post(okScorer, JSON.stringify({ proposition: "議案" }), duplicated),
    500,
    /内部エラー/,
  );
  assert.doesNotMatch(String(json["detail"]), /ユニットぶん/);
});

test("R10: GET /health は 200 で status ok", async () => {
  const res = await createApp({ scorer: okScorer }).request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "ok" });
});

test("知らない URL は 404 の problem details", async () => {
  await expectProblem(
    await createApp({ scorer: okScorer }).request("/nothing"),
    404,
    /見つからない/,
  );
});

test("R20: 採決が締め切りまでに終わらなければ 504", async () => {
  const never: Scorer = () => new Promise(() => {});
  const res = await createApp({ scorer: never, timeoutMs: 20 }).request("/resolutions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ proposition: "議案" }),
  });
  await expectProblem(res, 504, /時間内に終わらなかった/);
});

const body = (proposition: string) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ proposition }),
});

test("site R7: 200 文字の議案は採決し、201 文字なら 400", async () => {
  assert.equal(
    (await post(okScorer, JSON.stringify({ proposition: "あ".repeat(200) }))).status,
    200,
  );
  await expectProblem(
    await post(okScorer, JSON.stringify({ proposition: "あ".repeat(201) })),
    400,
    /議案が長すぎる/,
  );
});

test("site R2・R3: 上限に達していたら採点せずに 429 と Retry-After を返す", async () => {
  for (const [scope, detail] of [
    ["visitor", /あなたが今日使える回数/],
    ["site", /サイト全体の今日の回数/],
  ] as const) {
    const refused: Admission = { ok: false, scope, retryAfterMs: 1500 };
    const app = createApp({
      scorer: async () => assert.fail("採点してはいけない"),
      admit: async () => refused,
    });
    const res = await app.request("/resolutions", body("議案"));
    assert.equal(res.headers.get("retry-after"), "2");
    assert.match(String((await expectProblem(res, 429, /今日の採決は終了/))["detail"]), detail);
  }
});

test("site R1: 検査を通った議案だけを数える", async () => {
  let admitted = 0;
  const admit = async (): Promise<Admission> => {
    admitted++;
    return { ok: true };
  };
  const app = createApp({ scorer: okScorer, admit });
  assert.equal((await app.request("/resolutions", body("  "))).status, 400);
  assert.equal(admitted, 0);
  assert.equal((await app.request("/resolutions", body("議案"))).status, 200);
  assert.equal(admitted, 1);
});

test("site R8: 既定のログには種類・ステータス・ユニットだけを出し、議案やエラーの文を出さない", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const failing: Scorer = async (unit, proposition) => {
    throw Object.assign(new Error(`${unit.id} が ${proposition} で失敗`), { status: 400 });
  };
  await createApp({ scorer: failing }).request("/resolutions", body("秘密の議案"));
  const unexpected = async (): Promise<Admission> => {
    throw new Error("秘密の議案");
  };
  await createApp({ scorer: okScorer, admit: unexpected }).request(
    "/resolutions",
    body("秘密の議案"),
  );
  const lines = logged.mock.calls.map((call) => String(call.arguments[0]));
  assert.deepEqual(JSON.parse(lines[0]!), {
    name: "CouncilError",
    failures: UNITS.map((unit) => ({ unit: unit.id, name: "Error", status: 400 })),
  });
  assert.equal(lines[1], '{"name":"Error"}');
});
