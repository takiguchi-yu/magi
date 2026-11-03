import assert from "node:assert/strict";
import { test } from "node:test";

import { judgeUnit, resolve, soleDissenter } from "./judge.ts";
import type { JudgedUnit, VotingRule, UnitId, Verdict } from "./schema.ts";

const report = (score: number, condition: string | null = null) => ({
  score,
  reasoning: "理由",
  condition,
});

const judged = (id: UnitId, verdict: Verdict, condition: string | null = null): JudgedUnit => ({
  id,
  threshold: 1,
  score: verdict === "APPROVE" ? 2 : 0,
  reasoning: "理由",
  condition,
  verdict,
});

const withApprovals = (n: number): JudgedUnit[] =>
  (["LOGIC", "GUARDIAN", "VISIONARY"] as const).map((id, i) =>
    judged(id, i < n ? "APPROVE" : "DENY"),
  );

test("R1: 採点が閾値ちょうどなら賛成、閾値より 1 小さければ反対", () => {
  assert.equal(judgeUnit("LOGIC", 1, report(1)).verdict, "APPROVE");
  assert.equal(judgeUnit("LOGIC", 1, report(0)).verdict, "DENY");
  assert.equal(judgeUnit("LOGIC", 3, report(3)).verdict, "APPROVE");
  assert.equal(judgeUnit("LOGIC", 3, report(2)).verdict, "DENY");
});

test("R21: 閾値が +1 未満か整数でなければエラー", () => {
  for (const threshold of [0, -1, 1.5]) {
    assert.throws(() => judgeUnit("LOGIC", threshold, report(3)), /閾値/, String(threshold));
  }
});

test("契約: judgeUnit は引数を変更しない", () => {
  const input = report(3, "条件");
  const snapshot = structuredClone(input);
  judgeUnit("LOGIC", 1, input);
  assert.deepEqual(input, snapshot);
});

test("R2: 反対なら付帯条件を捨て、賛成なら残す", () => {
  assert.equal(judgeUnit("GUARDIAN", 1, report(0, "手順を用意する")).condition, null);
  assert.equal(judgeUnit("GUARDIAN", 1, report(3, "手順を用意する")).condition, "手順を用意する");
});

const table: {
  id: string;
  rule: VotingRule;
  approvals: number[];
  decision: "PASSED" | "REJECTED";
}[] = [
  { id: "T1", rule: "MAJORITY", approvals: [2, 3], decision: "PASSED" },
  { id: "T2", rule: "MAJORITY", approvals: [0, 1], decision: "REJECTED" },
  { id: "T3", rule: "UNANIMOUS", approvals: [3], decision: "PASSED" },
  { id: "T4", rule: "UNANIMOUS", approvals: [0, 1, 2], decision: "REJECTED" },
];

for (const row of table) {
  for (const n of row.approvals) {
    test(`R3 ${row.id}: ${row.rule} で賛成 ${n} なら ${row.decision}`, () => {
      assert.equal(resolve("議案", row.rule, withApprovals(n)).final_decision, row.decision);
    });
  }
}

test("R4: 可決なら、賛成したユニットの付帯条件だけをユニットの順に集める", () => {
  const units = [
    judged("LOGIC", "APPROVE", null),
    judged("GUARDIAN", "APPROVE", "切り戻し手順を用意する"),
    { ...judged("VISIONARY", "DENY"), condition: "反対側の条件" },
  ];
  assert.deepEqual(resolve("議案", "MAJORITY", units).user_conditions, ["切り戻し手順を用意する"]);
});

test("R5: 否決なら付帯条件は空", () => {
  const units = [
    judged("LOGIC", "APPROVE", "条件"),
    judged("GUARDIAN", "DENY"),
    judged("VISIONARY", "DENY"),
  ];
  assert.deepEqual(resolve("議案", "MAJORITY", units).user_conditions, []);
});

test("R20: 3 ユニットぶんでない、または識別名が重複していればエラー", () => {
  assert.throws(() => resolve("議案", "MAJORITY", withApprovals(3).slice(0, 2)));
  assert.throws(() =>
    resolve("議案", "MAJORITY", [
      judged("LOGIC", "APPROVE"),
      judged("LOGIC", "APPROVE"),
      judged("VISIONARY", "DENY"),
    ]),
  );
});

test("契約: resolve は引数の配列を変更しない", () => {
  const units = withApprovals(2);
  const snapshot = structuredClone(units);
  resolve("議案", "MAJORITY", units);
  assert.deepEqual(units, snapshot);
});

test("R30: 採点したモデル名があれば判定に引き継ぎ、無ければ項目を作らない", () => {
  assert.equal(
    judgeUnit("LOGIC", 1, { ...report(2), model: "gemini-3.7-flash" }).model,
    "gemini-3.7-flash",
  );
  assert.equal("model" in judgeUnit("LOGIC", 1, report(2)), false);
});

test("D17: 反対がちょうど 1 つなら、その識別名を返す", () => {
  const units = [
    judged("LOGIC", "APPROVE"),
    judged("GUARDIAN", "APPROVE"),
    judged("VISIONARY", "DENY"),
  ];
  assert.equal(soleDissenter({ units }), "VISIONARY");
  const guardianOnly = [
    judged("LOGIC", "APPROVE"),
    judged("GUARDIAN", "DENY"),
    judged("VISIONARY", "APPROVE"),
  ];
  assert.equal(soleDissenter({ units: guardianOnly }), "GUARDIAN");
});

test("D17: 反対が 0 か 2 つ以上なら null を返す", () => {
  for (const n of [3, 1, 0]) {
    assert.equal(soleDissenter({ units: withApprovals(n) }), null, `賛成 ${n}`);
  }
});

test("D17: 採決規則によらず、全会一致で否決された決議でも反対が 1 つなら返す", () => {
  const units = [
    judged("LOGIC", "APPROVE"),
    judged("GUARDIAN", "APPROVE"),
    judged("VISIONARY", "DENY"),
  ];
  const resolution = resolve("議案", "UNANIMOUS", units);
  assert.equal(resolution.final_decision, "REJECTED");
  assert.equal(soleDissenter(resolution), "VISIONARY");
});

test("契約: soleDissenter は引数を変更しない", () => {
  const units = [
    judged("LOGIC", "APPROVE"),
    judged("GUARDIAN", "APPROVE"),
    judged("VISIONARY", "DENY"),
  ];
  const before = structuredClone(units);
  soleDissenter({ units });
  assert.deepEqual(units, before);
});
