// 採決の進行。3 ユニットに議案を採点させ、判定と決議を出す。

import { judgeUnit, resolve } from "./judge.ts";
import type { Resolution, UnitId, VotingRule, UnitReport } from "./schema.ts";
import type { Unit } from "./units.ts";

/** 採点役。議案とそのユニットの定義だけを受け取る（R8）。提供元ごとに差し替える。
 * 上限などで当面は再試行しても無駄なときは QuotaExhausted を投げる（R26）。 */
export type Scorer = (unit: Unit, proposition: string) => Promise<UnitReport>;

/** 採点役が当面使えない（1 日の上限など）。再試行せずに止めるための印。 */
export class QuotaExhausted extends Error {
  readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.name = "QuotaExhausted";
    this.retryAfterMs = retryAfterMs;
  }
}

/** 採点に失敗したユニットとその原因（R9）。 */
export class CouncilError extends Error {
  readonly failures: readonly { unitId: UnitId; error: unknown }[];
  constructor(failures: readonly { unitId: UnitId; error: unknown }[]) {
    super(
      `採点に失敗したユニットがあるため決議を出せない\n${failures.map((f) => `${f.unitId}: ${errorMessage(f.error)}`).join("\n")}`,
    );
    this.name = "CouncilError";
    this.failures = failures;
  }

  get quotaExhausted(): boolean {
    return this.failures.some((f) => f.error instanceof QuotaExhausted);
  }
}

/** R8・R9: 各ユニットを互いの出力を見せずに並列で採点させ、1 つでも失敗したら決議を出さない。 */
export async function convene(
  proposition: string,
  rule: VotingRule,
  units: readonly Unit[],
  scorer: Scorer,
): Promise<Resolution> {
  const results = await Promise.allSettled(units.map((unit) => scorer(unit, proposition)));
  const failures = results.flatMap((result, index) =>
    result.status === "rejected"
      ? [{ unitId: units[index]!.id, error: result.reason as unknown }]
      : [],
  );
  if (failures.length > 0) throw new CouncilError(failures);
  const judged = results.map((result, index) => {
    const unit = units[index]!;
    return judgeUnit(unit.id, unit.threshold, (result as PromiseFulfilledResult<UnitReport>).value);
  });
  return resolve(proposition, rule, judged);
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
