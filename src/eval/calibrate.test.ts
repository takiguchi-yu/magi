import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { QuotaExhausted, type Scorer } from "../council.ts";
import type { UnitId } from "../schema.ts";
import { UNITS } from "../units.ts";
import {
  analyzeCalibration,
  calibrationExitCode,
  formatCalibration,
  loadCalibrationCases,
  runCalibration,
} from "./calibrate.ts";
import type { RunRecord, SmokeCase } from "./smoke.ts";

type Scores = Record<UnitId, number>;

/** 議案ごとの採点を決め打ちで返す偽の採点役。 */
function scorerFrom(table: Record<string, Scores>): Scorer {
  return async (unit, proposition) => ({
    score: table[proposition]![unit.id],
    reasoning: "理由",
    condition: null,
  });
}

const caseOf = (id: string, expected: Record<UnitId, "+" | "-">): SmokeCase => ({
  id,
  proposition: id,
  expected,
});

// 10 件。LOGIC は 8 件で +2 以上（賛成率 80%）、GUARDIAN は予想どおり、VISIONARY は 1 件だけ +1。
const cases: SmokeCase[] = Array.from({ length: 10 }, (_, i) =>
  caseOf(`c${i}`, {
    LOGIC: i < 5 ? "+" : "-",
    GUARDIAN: i % 2 === 0 ? "+" : "-",
    VISIONARY: i < 5 ? "+" : "-",
  }),
);
const table: Record<string, Scores> = Object.fromEntries(
  cases.map((c, i) => [
    c.id,
    {
      LOGIC: i < 8 ? (i < 5 ? 3 : 2) : 0,
      GUARDIAN: i % 2 === 0 ? 2 : -2,
      VISIONARY: i === 0 ? 1 : -1,
    },
  ]),
);

test("R1: 各議案を 1 回ずつ採決し、採決ごとに記録を渡す", async () => {
  const records: RunRecord[] = [];
  const report = await runCalibration(cases, scorerFrom(table), UNITS, (r) => records.push(r));
  assert.equal(records.length, 10);
  assert.deepEqual(
    records.map((r) => r.run),
    Array(10).fill(0),
  );
  assert.equal(report.judged, 10);
});

test("R2・R3: 今の閾値での賛成率・一致率・κ と、範囲外・κ 不合格の印", async () => {
  const report = await runCalibration(cases, scorerFrom(table), UNITS);
  const logic = report.units.find((u) => u.id === "LOGIC")!;
  assert.equal(logic.current.approvalRate, 0.8);
  assert.equal(logic.inRange, false);
  assert.equal(logic.current.agreement, 0.7);
  const guardian = report.units.find((u) => u.id === "GUARDIAN")!;
  assert.deepEqual(
    [guardian.current.approvalRate, guardian.current.agreement, guardian.current.kappa],
    [0.5, 1, 1],
  );
  assert.equal(guardian.kappaPassed, true);
  assert.equal(guardian.inRange, true);
});

test("R5: 賛成率を 70% 以下にする最小の閾値を提案し、閾値は変えない", async () => {
  const report = await runCalibration(cases, scorerFrom(table), UNITS);
  const logic = report.units.find((u) => u.id === "LOGIC")!;
  assert.equal(logic.current.threshold, 1);
  assert.equal(logic.suggested?.threshold, 3); // +2 では 80%、+3 で 50%
  assert.equal(logic.suggested?.approvalRate, 0.5);
  assert.equal(logic.suggested?.agreement, 1);
  assert.equal(UNITS.find((u) => u.id === "LOGIC")!.threshold, 1);
});

test("R6: 閾値 +1 でも賛成率が 30% 未満なら、閾値では直せないと案内する", async () => {
  const report = await runCalibration(cases, scorerFrom(table), UNITS);
  const visionary = report.units.find((u) => u.id === "VISIONARY")!;
  assert.equal(visionary.current.approvalRate, 0.1);
  assert.match(visionary.note ?? "", /閾値では 30〜70% に入らない/);
});

test("R4: 予想も判定も 1 つの符号だけなら κ は計算できず、合格にしない", () => {
  const allPlus = [
    caseOf("a", { LOGIC: "+", GUARDIAN: "+", VISIONARY: "+" }),
    caseOf("b", { LOGIC: "+", GUARDIAN: "-", VISIONARY: "+" }),
  ];
  const records: RunRecord[] = allPlus.map((c, i) => ({
    caseId: c.id,
    run: 0,
    matched: true,
    resolution: {
      proposition: c.id,
      voting_rule: "MAJORITY",
      final_decision: "PASSED",
      user_conditions: [],
      units: UNITS.map((u) => ({
        id: u.id,
        threshold: 1,
        score: u.id === "GUARDIAN" ? (i === 0 ? 2 : -2) : 3,
        reasoning: "",
        condition: null,
        verdict: u.id === "GUARDIAN" && i === 1 ? "DENY" : "APPROVE",
      })),
    },
  }));
  const report = analyzeCalibration(allPlus, records);
  const logic = report.units.find((u) => u.id === "LOGIC")!;
  assert.equal(logic.current.kappa, null);
  assert.equal(logic.kappaPassed, false);
  assert.match(formatCalibration(report), /κ 計算できない/);
});

test("R7: 3 組の相関を出し、絶対値 0.5 超に警告、分散 0 は計算できない", async () => {
  const report = await runCalibration(cases, scorerFrom(table), UNITS);
  const lg = report.correlations.find((c) => c.pair.join() === "LOGIC,GUARDIAN")!;
  assert.equal(report.correlations.length, 3);
  assert.equal(typeof lg.r, "number");
  const flat: Record<string, Scores> = Object.fromEntries(
    cases.map((c, i) => [c.id, { LOGIC: 2, GUARDIAN: i, VISIONARY: i }]),
  );
  const flatReport = await runCalibration(cases, scorerFrom(flat), UNITS);
  assert.equal(flatReport.correlations.find((c) => c.pair.join() === "LOGIC,GUARDIAN")!.r, null);
  const gv = flatReport.correlations.find((c) => c.pair.join() === "GUARDIAN,VISIONARY")!;
  assert.equal(gv.r, 1);
  assert.equal(gv.warn, true);
});

test("R8: 賛成のうち付帯条件付きの割合を数える", async () => {
  const scorer: Scorer = async (unit, proposition) => ({
    score: table[proposition]![unit.id],
    reasoning: "理由",
    condition: unit.id === "LOGIC" ? "条件" : null,
  });
  const report = await runCalibration(cases, scorer, UNITS);
  // 賛成は LOGIC 8・GUARDIAN 5・VISIONARY 1 の計 14、付帯条件付きは LOGIC の 8
  assert.deepEqual([report.approvals, report.conditionalApprovals], [14, 8]);
});

test("R9・R10: 失敗した議案は指標から除き、上限なら中断して終了コード 2", async () => {
  let calls = 0;
  const scorer: Scorer = async (unit, proposition) => {
    calls++;
    if (proposition === "c2") throw new QuotaExhausted("上限", 1000);
    return { score: table[proposition]![unit.id], reasoning: "理由", condition: null };
  };
  const report = await runCalibration(cases, scorer, UNITS);
  assert.equal(report.judged, 2);
  assert.deepEqual(
    report.failures.map((f) => f.caseId),
    ["c2"],
  );
  const text = formatCalibration(report);
  assert.match(text, /一部の議案だけで計算した仮の値/);
  assert.match(text, /失敗: c2: .*上限/);
  assert.doesNotMatch(text, /提案:/);
  assert.match(report.aborted ?? "", /上限/);
  assert.equal(calls, 9);
  assert.equal(calibrationExitCode(report), 2);
});

test("R10: 全ユニットが κ 合格かつ賛成率 30〜70% なら 0、それ以外は 1", async () => {
  const good: Record<string, Scores> = Object.fromEntries(
    cases.map((c, i) => [
      c.id,
      { LOGIC: i < 5 ? 2 : -1, GUARDIAN: i % 2 === 0 ? 2 : -2, VISIONARY: i < 5 ? 3 : -3 },
    ]),
  );
  assert.equal(calibrationExitCode(await runCalibration(cases, scorerFrom(good), UNITS)), 0);
  assert.equal(calibrationExitCode(await runCalibration(cases, scorerFrom(table), UNITS)), 1);
});

test("R11: 議案のファイルが無い・壊れている・形が違うなら、案内を返して API を呼ばない", () => {
  const dir = mkdtempSync(join(tmpdir(), "magi-cal-"));
  const write = (name: string, body: string): string => {
    const path = join(dir, name);
    writeFileSync(path, body);
    return path;
  };
  const ok = {
    id: "a",
    proposition: "議案",
    expected: { LOGIC: "+", GUARDIAN: "-", VISIONARY: "+" },
  };
  const bad: [string, string, RegExp][] = [
    ["none.json", "", /がありません/],
    ["broken.json", "[{", /JSON として読めません/],
    ["empty.json", "[]", /空/],
    ["dup.json", JSON.stringify([ok, ok]), /id が重複/],
    [
      "fullwidth.json",
      JSON.stringify([{ ...ok, expected: { ...ok.expected, LOGIC: "＋" } }]),
      /LOGIC の予想の符号/,
    ],
    [
      "missing.json",
      JSON.stringify([{ ...ok, expected: { LOGIC: "+", GUARDIAN: "-" } }]),
      /VISIONARY の予想の符号/,
    ],
  ];
  for (const [name, body, pattern] of bad) {
    const path = name === "none.json" ? join(dir, name) : write(name, body);
    const result = loadCalibrationCases(path);
    assert.equal(result.ok, false, name);
    if (!result.ok) {
      assert.match(result.message, pattern, name);
      assert.match(result.message, /半角の "\+" か "-"/, name);
    }
  }
  const good = loadCalibrationCases(write("good.json", JSON.stringify([ok])));
  assert.equal(good.ok, true);
});

test("R12: 今の閾値が +1 でなくても、初期閾値 +1 での一致率と κ を出す", async () => {
  const raised = UNITS.map((u) => (u.id === "LOGIC" ? { ...u, threshold: 3 } : u));
  const report = await runCalibration(cases, scorerFrom(table), raised);
  const logic = report.units.find((u) => u.id === "LOGIC")!;
  assert.deepEqual(
    [logic.current.threshold, logic.current.approvalRate, logic.current.agreement],
    [3, 0.5, 1],
  );
  assert.deepEqual(
    [logic.baseline.threshold, logic.baseline.approvalRate, logic.baseline.agreement],
    [1, 0.8, 0.7],
  );
  const text = formatCalibration(report);
  assert.match(text, /LOGIC（今の閾値 \+3）/);
  assert.match(text, /初期閾値 \+1: 賛成率 80%、一致 70%/);
});

test("R13: 採点に使ったモデルの内訳を出し、混ざっていれば警告する", async () => {
  const scorer: Scorer = async (unit, proposition) => ({
    score: table[proposition]![unit.id],
    reasoning: "理由",
    condition: null,
    model: proposition === "c9" ? "m2" : "m1",
  });
  const report = await runCalibration(cases, scorer, UNITS);
  assert.deepEqual(report.modelCounts, { m1: 27, m2: 3 });
  assert.match(
    formatCalibration(report),
    /採点に使ったモデル: m1 27 \/ m2 3（モデルが混ざっている/,
  );
});

test("R5・R6: 最大の閾値でも 70% を超えるなら提案は無く、+1 で 70% 超・次で 30% 未満なら案内する", async () => {
  const high: Record<string, Scores> = Object.fromEntries(
    cases.map((c) => [c.id, { LOGIC: 5, GUARDIAN: 2, VISIONARY: 2 }]),
  );
  const highReport = await runCalibration(cases, scorerFrom(high), UNITS);
  const logic = highReport.units.find((u) => u.id === "LOGIC")!;
  assert.equal(logic.suggested, null);
  assert.match(logic.note ?? "", /閾値を \+5 にしても賛成率が 70% を超える/);

  // GUARDIAN は 8 件が +1、2 件が +2。+1 では 100%、+2 では 20%
  const cliff: Record<string, Scores> = Object.fromEntries(
    cases.map((c, i) => [c.id, { LOGIC: 0, GUARDIAN: i < 8 ? 1 : 2, VISIONARY: 0 }]),
  );
  const guardian = (await runCalibration(cases, scorerFrom(cliff), UNITS)).units.find(
    (u) => u.id === "GUARDIAN",
  )!;
  assert.deepEqual([guardian.suggested?.threshold, guardian.suggested?.approvalRate], [2, 0.2]);
  assert.match(guardian.note ?? "", /閾値では 30〜70% に入らない/);
});
