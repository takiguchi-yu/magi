// 動作確認。素の文で書いた議案を 5 回ずつ採決し、ユーザーが付けた予想の符号どおりに判定されるかを数える。
// プロンプトの良し悪しは測らない（それは較正の 20 件で測る）。

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  convene,
  CouncilError,
  type Scorer,
  type Resolution,
  type UnitId,
  type Verdict,
  UNITS,
  type Unit,
} from "@magi/core";
import { loadDotEnv } from "@magi/env";

import { type SelectedScorer, selectScorer } from "./scorer.ts";

export type ExpectedSign = "+" | "-";

export interface SmokeCase {
  id: string;
  proposition: string;
  /** ユーザーが付けた予想の符号。+ は賛成、- は反対。AI が付けるとその AI の好みにプロンプトを寄せてしまうので、ユーザーが確定する。 */
  expected: Record<UnitId, ExpectedSign>;
}

export interface CaseResult {
  id: string;
  hits: number;
  runs: number;
  /** 採点に失敗して判定できなかった回のエラー文。外れとして数える。 */
  errors: string[];
  passed: boolean;
}

export interface SmokeReport {
  cases: CaseResult[];
  approvals: number;
  conditionalApprovals: number;
  /** ユニットの採点に使ったモデルごとの回数（R31）。モデルが混ざった回を見分けるため。 */
  modelCounts: Record<string, number>;
  /** API の上限で中断したときの理由（R27）。 */
  aborted?: string;
  passed: boolean;
}

/** 採決 1 回ぶんの記録。外れた回の理由を後から読むために使う（R25）。 */
export interface RunRecord {
  caseId: string;
  run: number;
  matched: boolean;
  resolution?: Resolution;
  error?: string;
}

export const RUNS_PER_CASE = 5;
export const REQUIRED_HITS = 4;

/** 終了コード。実行失敗は不合格と区別する（R22）。 */
export const EXIT_PASSED = 0;
export const EXIT_FAILED = 1;
export const EXIT_RUN_ERROR = 2;

const toSign = (verdict: Verdict): ExpectedSign => (verdict === "APPROVE" ? "+" : "-");

/** R18・R19・R22: 議案を 1 件ずつ順に採決し、3 ユニットとも予想どおりだった回を数える。失敗した回は記録して続ける。 */
export async function runSmoke(
  cases: readonly SmokeCase[],
  scorer: Scorer,
  units: readonly Unit[] = UNITS,
  runs: number = RUNS_PER_CASE,
  requiredHits: number = REQUIRED_HITS,
  onRun: (record: RunRecord) => void = () => {},
): Promise<SmokeReport> {
  const results: CaseResult[] = [];
  let approvals = 0;
  let conditionalApprovals = 0;
  const modelCounts: Record<string, number> = {};
  let aborted: string | undefined;
  for (const smokeCase of cases) {
    if (aborted !== undefined) break;
    let hits = 0;
    let attempted = 0;
    const errors: string[] = [];
    for (let run = 0; run < runs; run++) {
      attempted++;
      let resolution;
      try {
        resolution = await convene(smokeCase.proposition, "MAJORITY", units, scorer);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(message);
        onRun({ caseId: smokeCase.id, run, matched: false, error: message });
        if (error instanceof CouncilError && error.quotaExhausted) {
          aborted = message; // R27: 上限なら残りの採決は全部失敗するので止める
          break;
        }
        continue;
      }
      const allMatch = resolution.units.every(
        (unit) => toSign(unit.verdict) === smokeCase.expected[unit.id],
      );
      if (allMatch) hits++;
      onRun({ caseId: smokeCase.id, run, matched: allMatch, resolution });
      for (const unit of resolution.units) {
        const model = unit.model ?? "不明";
        modelCounts[model] = (modelCounts[model] ?? 0) + 1;
        if (unit.verdict !== "APPROVE") continue;
        approvals++;
        if (unit.condition !== null) conditionalApprovals++;
      }
    }
    results.push({ id: smokeCase.id, hits, runs: attempted, errors, passed: hits >= requiredHits });
  }
  return {
    cases: results,
    approvals,
    conditionalApprovals,
    modelCounts,
    ...(aborted === undefined ? {} : { aborted }),
    passed:
      aborted === undefined && results.length === cases.length && results.every((r) => r.passed),
  };
}

/** R19・R22・R27: 中断か実行失敗が 1 回でもあれば 2、不合格があれば 1、すべて合格なら 0。 */
export function exitCodeFor(report: SmokeReport): number {
  if (report.aborted !== undefined || report.cases.some((c) => c.errors.length > 0))
    return EXIT_RUN_ERROR;
  return report.passed ? EXIT_PASSED : EXIT_FAILED;
}

export function formatReport(report: SmokeReport): string {
  const lines = report.cases.flatMap((c) => [
    `${c.passed ? "合格" : "不合格"}  ${c.id}  予想どおり ${c.hits}/${c.runs}${c.errors.length > 0 ? `  実行失敗 ${c.errors.length}` : ""}`,
    ...c.errors.map((e) => `    失敗: ${e.replaceAll("\n", " / ")}`),
  ]);
  const rate =
    report.approvals === 0
      ? "-"
      : `${Math.round((report.conditionalApprovals / report.approvals) * 100)}%`;
  lines.push(
    "",
    `賛成のうち付帯条件付き: ${report.conditionalApprovals}/${report.approvals}（${rate}）`,
  );
  const models = Object.entries(report.modelCounts).map(([m, n]) => `${m} ${n}`);
  if (models.length > 0) lines.push(`採点に使ったモデル: ${models.join(" / ")}`);
  if (report.aborted !== undefined) {
    lines.push("", `中断: ${report.aborted.replaceAll("\n", " / ")}`);
  }
  const code = exitCodeFor(report);
  lines.push(
    code === EXIT_PASSED
      ? "結果: 合格"
      : code === EXIT_FAILED
        ? "結果: 不合格（外れた議案は、まずユニットの理由を読む）"
        : "結果: 実行失敗あり（失敗した回は外れとして数えた。再実行して確かめる）",
  );
  return lines.join("\n");
}

if (import.meta.main) {
  loadDotEnv(); // R23
  let casesPath: string | undefined;
  let selected: SelectedScorer;
  try {
    const { values, positionals } = parseArgs({
      options: { scorer: { type: "string", default: "gemini" } },
      allowPositionals: true,
    });
    casesPath = positionals[0];
    selected = await selectScorer(values.scorer, process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(EXIT_RUN_ERROR);
  }
  const path = casesPath ?? fileURLToPath(new URL("../cases/smoke.json", import.meta.url));
  const cases = JSON.parse(readFileSync(path, "utf8")) as SmokeCase[];
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const logPath = fileURLToPath(new URL(`../results/smoke-${stamp}.jsonl`, import.meta.url));
  mkdirSync(dirname(logPath), { recursive: true });
  const report = await runSmoke(
    cases,
    selected.scorer,
    UNITS,
    RUNS_PER_CASE,
    REQUIRED_HITS,
    (record) => {
      appendFileSync(logPath, `${JSON.stringify(record)}\n`); // R25
      console.error(
        `${record.caseId} #${record.run + 1}: ${record.error ? "実行失敗" : record.matched ? "予想どおり" : "外れ"}`,
      );
    },
  );
  console.log(formatReport(report));
  const usage = selected.usageReport();
  if (usage !== "") console.log(usage);
  console.log(`採決ごとの記録: ${logPath}`);
  await selected.dispose();
  process.exitCode = exitCodeFor(report);
}
