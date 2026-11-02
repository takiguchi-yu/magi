import assert from "node:assert/strict";
import { test } from "node:test";

import { convene, CouncilError, QuotaExhausted, type Scorer } from "./council.ts";
import { UNITS, type Unit } from "./units.ts";

test("R8: 各ユニットの採点役には議案とそのユニットの定義だけを渡す", async () => {
  const calls: unknown[][] = [];
  const scorer: Scorer = async (...args) => {
    calls.push(args);
    return { score: 2, reasoning: "理由", condition: null };
  };
  await convene("議案", "MAJORITY", UNITS, scorer);
  assert.equal(calls.length, 3);
  for (const [i, args] of calls.entries()) {
    assert.deepEqual(args, [UNITS[i], "議案"]);
  }
});

test("R8: 採点役の出力から判定と決議を出す", async () => {
  const scores: Record<string, number> = { LOGIC: 2, GUARDIAN: 0, VISIONARY: 3 };
  const scorer: Scorer = async (unit: Unit) => ({
    score: scores[unit.id]!,
    reasoning: "理由",
    condition: null,
  });
  const resolution = await convene("議案", "MAJORITY", UNITS, scorer);
  assert.deepEqual(
    resolution.units.map((u) => [u.id, u.verdict]),
    [
      ["LOGIC", "APPROVE"],
      ["GUARDIAN", "DENY"],
      ["VISIONARY", "APPROVE"],
    ],
  );
  assert.equal(resolution.final_decision, "PASSED");
});

test("R9: 1 ユニットでも採点に失敗したら、そのユニット名を含むエラーで決議を出さない", async () => {
  const scorer: Scorer = async (unit) => {
    if (unit.id === "GUARDIAN") throw new Error("通信エラー");
    return { score: 2, reasoning: "理由", condition: null };
  };
  await assert.rejects(convene("議案", "MAJORITY", UNITS, scorer), /GUARDIAN: 通信エラー/);
});

test("R9: 失敗の中身を CouncilError に持たせ、上限による失敗かを見分けられる", async () => {
  const scorer: Scorer = async (unit) => {
    if (unit.id === "VISIONARY") throw new QuotaExhausted("上限", 1000);
    return { score: 2, reasoning: "理由", condition: null };
  };
  await assert.rejects(convene("議案", "MAJORITY", UNITS, scorer), (error: unknown) => {
    assert.ok(error instanceof CouncilError);
    assert.deepEqual(
      error.failures.map((f) => f.unitId),
      ["VISIONARY"],
    );
    assert.equal(error.quotaExhausted, true);
    return true;
  });
});
