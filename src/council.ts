// 採決の進行。3 ユニットに議案を採点させ、判定と決議を出す。

import { judgeUnit, resolve } from "./judge.ts";
import type { Resolution, VotingRule, UnitReport } from "./schema.ts";
import type { Unit } from "./units.ts";

/** 採点役。議案とそのユニットの定義だけを受け取る（R8）。提供元ごとに差し替える。 */
export type Scorer = (unit: Unit, proposition: string) => Promise<UnitReport>;

/** R8・R9: 各ユニットを互いの出力を見せずに並列で採点させ、1 つでも失敗したら決議を出さない。 */
export async function convene(
  proposition: string,
  rule: VotingRule,
  units: readonly Unit[],
  scorer: Scorer,
): Promise<Resolution> {
  const results = await Promise.allSettled(units.map((unit) => scorer(unit, proposition)));
  const failures = results.flatMap((result, index) =>
    result.status === "rejected" ? [`${units[index]!.id}: ${errorMessage(result.reason)}`] : [],
  );
  if (failures.length > 0) {
    throw new Error(`採点に失敗したユニットがあるため決議を出せない\n${failures.join("\n")}`);
  }
  const judged = results.map((result, index) => {
    const unit = units[index]!;
    return judgeUnit(unit.id, unit.threshold, (result as PromiseFulfilledResult<UnitReport>).value);
  });
  return resolve(proposition, rule, judged);
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
