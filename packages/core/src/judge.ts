// 採点から判定と決議を出す純粋関数（ADR 0001）。副作用を持たない。

import type { Decision, JudgedUnit, Resolution, VotingRule, UnitId, UnitReport } from "./schema.ts";

/** 閾値の下限。0 は「現状維持と差が無い」なので、賛成にできる閾値は +1 から（ADR 0001）。 */
export const MIN_THRESHOLD = 1;

/** R1・R2・R21: 採点が閾値以上なら賛成。反対なら付帯条件を捨てる。 */
export function judgeUnit(id: UnitId, threshold: number, report: UnitReport): JudgedUnit {
  if (!Number.isInteger(threshold) || threshold < MIN_THRESHOLD) {
    throw new Error(`${id} の閾値は ${MIN_THRESHOLD} 以上の整数にする: ${threshold}`);
  }
  const verdict = report.score >= threshold ? "APPROVE" : "DENY";
  return {
    id,
    threshold,
    score: report.score,
    reasoning: report.reasoning,
    condition: verdict === "APPROVE" ? report.condition : null,
    verdict,
    ...(report.model === undefined ? {} : { model: report.model }), // R30
  };
}

/** R3（T1〜T4）: 採決規則と賛成の数から決議を出す。 */
export function decide(rule: VotingRule, approvals: number, total: number): Decision {
  const needed = rule === "MAJORITY" ? Math.floor(total / 2) + 1 : total;
  return approvals >= needed ? "PASSED" : "REJECTED";
}

const UNIT_COUNT = 3;

/** R3〜R5・R20: 3 ユニットの判定を集計して決議にする。 */
export function resolve(
  proposition: string,
  rule: VotingRule,
  judged: readonly JudgedUnit[],
): Resolution {
  const ids = new Set(judged.map((unit) => unit.id));
  if (judged.length !== UNIT_COUNT || ids.size !== UNIT_COUNT) {
    throw new Error(`判定は ${UNIT_COUNT} ユニットぶん、識別名の重複なしで渡す必要がある`);
  }
  const approvals = judged.filter((unit) => unit.verdict === "APPROVE").length;
  const decision = decide(rule, approvals, judged.length);
  const userConditions =
    decision === "PASSED"
      ? judged.flatMap((unit) =>
          unit.verdict === "APPROVE" && unit.condition !== null ? [unit.condition] : [],
        )
      : [];
  return {
    proposition,
    voting_rule: rule,
    final_decision: decision,
    user_conditions: userConditions,
    units: [...judged],
  };
}

/**
 * .scratch/web-design/spec.md の D17: 反対がちょうど 1 つの決議なら、反対したユニットの識別名を返す。
 * 反対が 0 か 2 つ以上なら null。採決規則と決議（可決・否決）は見ない。
 */
export function soleDissenter(resolution: Pick<Resolution, "units">): UnitId | null {
  const dissenters = resolution.units.filter((unit) => unit.verdict === "DENY");
  return dissenters.length === 1 ? dissenters[0]!.id : null;
}
