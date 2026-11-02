import assert from "node:assert/strict";
import { test } from "node:test";

import { QuotaExhausted, type Scorer } from "../council.ts";
import { UNITS } from "../units.ts";
import {
  EXIT_FAILED,
  EXIT_PASSED,
  EXIT_RUN_ERROR,
  exitCodeFor,
  formatReport,
  runSmoke,
  type RunRecord,
  type SmokeCase,
} from "./smoke.ts";

const smokeCase: SmokeCase = {
  id: "c1",
  proposition: "議案",
  expected: { LOGIC: "+", GUARDIAN: "+", VISIONARY: "-" },
};

/** 採決の回ごとに VISIONARY の採点を変える偽の採点役。visionaryScores[n] が n 回目の採決の値。 */
function scorerWith(visionaryScores: number[]): Scorer {
  let round = -1;
  return async (unit) => {
    if (unit.id === "LOGIC") round++;
    const score = unit.id === "VISIONARY" ? visionaryScores[round]! : 2;
    return { score, reasoning: "理由", condition: unit.id === "GUARDIAN" ? "条件" : null };
  };
}

test("R18: 5 回中 4 回、3 ユニットとも予想どおりなら合格", async () => {
  const report = await runSmoke([smokeCase], scorerWith([0, 0, 0, 0, 3]));
  assert.deepEqual(report.cases[0], { id: "c1", hits: 4, runs: 5, errors: [], passed: true });
  assert.equal(report.passed, true);
});

test("R18: 5 回中 3 回なら不合格", async () => {
  const report = await runSmoke([smokeCase], scorerWith([0, 0, 0, 3, 3]));
  assert.equal(report.cases[0]!.hits, 3);
  assert.equal(report.passed, false);
});

test("R19: 賛成のうち付帯条件が付いた割合と、議案ごとの一致回数を表示する", async () => {
  // 予想どおりの 4 回は賛成 2（うち条件付き 1）、外れた 1 回は賛成 3（うち条件付き 1）
  const report = await runSmoke([smokeCase], scorerWith([0, 0, 0, 0, 3]));
  assert.equal(report.approvals, 11);
  assert.equal(report.conditionalApprovals, 5);
  const text = formatReport(report);
  assert.match(text, /予想どおり 4\/5/);
  assert.match(text, /付帯条件付き: 5\/11（45%）/);
});

test("R19: すべて合格なら終了コード 0、不合格があれば 1", async () => {
  assert.equal(exitCodeFor(await runSmoke([smokeCase], scorerWith([0, 0, 0, 0, 3]))), EXIT_PASSED);
  assert.equal(exitCodeFor(await runSmoke([smokeCase], scorerWith([0, 0, 0, 3, 3]))), EXIT_FAILED);
});

test("R22: 採点に失敗した回は外れとして数えて続け、終了コード 2 で終える", async () => {
  let round = -1;
  const scorer: Scorer = async (unit) => {
    if (unit.id === "LOGIC") round++;
    if (round === 1 && unit.id === "GUARDIAN") throw new Error("503");
    return { score: unit.id === "VISIONARY" ? 0 : 2, reasoning: "理由", condition: null };
  };
  const report = await runSmoke([smokeCase, { ...smokeCase, id: "c2" }], scorer);
  assert.equal(report.cases[0]!.hits, 4);
  assert.equal(report.cases[0]!.errors.length, 1);
  assert.match(report.cases[0]!.errors[0]!, /GUARDIAN: 503/);
  assert.equal(report.cases[1]!.hits, 5);
  assert.equal(exitCodeFor(report), EXIT_RUN_ERROR);
  assert.match(formatReport(report), /実行失敗 1/);
});

test("R25: 採決ごとに、予想どおりだったかと決議（失敗ならエラー文）を記録する", async () => {
  let round = -1;
  const scorer: Scorer = async (unit) => {
    if (unit.id === "LOGIC") round++;
    if (round === 0 && unit.id === "GUARDIAN") throw new Error("503");
    return {
      score: unit.id === "VISIONARY" ? (round === 2 ? 3 : 0) : 2,
      reasoning: `${unit.id} の理由`,
      condition: null,
    };
  };
  const records: RunRecord[] = [];
  await runSmoke([smokeCase], scorer, UNITS, 3, 2, (record) => records.push(record));
  assert.deepEqual(
    records.map((r) => [r.run, r.matched, r.error !== undefined]),
    [
      [0, false, true],
      [1, true, false],
      [2, false, false],
    ],
  );
  assert.match(records[0]!.error!, /GUARDIAN: 503/);
  assert.equal(records[2]!.resolution!.units[2]!.reasoning, "VISIONARY の理由");
});

test("R27: 上限で採点できなくなったら残りの採決をせずに中断し、終了コード 2", async () => {
  let round = -1;
  let calls = 0;
  const scorer: Scorer = async (unit) => {
    calls++;
    if (unit.id === "LOGIC") round++;
    if (round === 1) throw new QuotaExhausted("API の上限に達した", 28_600_000);
    return { score: unit.id === "VISIONARY" ? 0 : 2, reasoning: "理由", condition: null };
  };
  const report = await runSmoke([smokeCase, { ...smokeCase, id: "c2" }], scorer);
  assert.equal(calls, 6); // 1 回目の 3 ユニットと、上限に当たった 2 回目の 3 ユニットだけ
  assert.equal(report.cases.length, 1);
  assert.deepEqual([report.cases[0]!.hits, report.cases[0]!.runs], [1, 2]);
  assert.match(report.aborted ?? "", /上限/);
  assert.equal(report.passed, false);
  assert.equal(exitCodeFor(report), EXIT_RUN_ERROR);
  assert.match(formatReport(report), /中断: /);
});

test("R31: 採点に使ったモデルごとの回数を数えて表示する", async () => {
  const scorer: Scorer = async (unit) => ({
    score: unit.id === "VISIONARY" ? 0 : 2,
    reasoning: "理由",
    condition: null,
    model: unit.id === "LOGIC" ? "m1" : "m2",
  });
  const report = await runSmoke([smokeCase], scorer, UNITS, 2, 1);
  assert.deepEqual(report.modelCounts, { m1: 2, m2: 4 });
  assert.match(formatReport(report), /採点に使ったモデル: m1 2 \/ m2 4/);
});
