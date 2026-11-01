// 動作確認。素の文で書いた議案を 5 回ずつ採決し、ユーザーが付けた予想の符号どおりに判定されるかを数える。
// プロンプトの良し悪しは測らない（それは較正の 20 件で測る）。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { convene, type Scorer } from "../council.ts";
import { createGeminiScorer, geminiGenerate } from "../llm/gemini.ts";
import type { UnitId, Verdict } from "../schema.ts";
import { UNITS, type Unit } from "../units.ts";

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
  passed: boolean;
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
): Promise<SmokeReport> {
  const results: CaseResult[] = [];
  let approvals = 0;
  let conditionalApprovals = 0;
  for (const smokeCase of cases) {
    let hits = 0;
    const errors: string[] = [];
    for (let run = 0; run < runs; run++) {
      let resolution;
      try {
        resolution = await convene(smokeCase.proposition, "MAJORITY", units, scorer);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
        continue;
      }
      const allMatch = resolution.units.every((unit) => toSign(unit.verdict) === smokeCase.expected[unit.id]);
      if (allMatch) hits++;
      for (const unit of resolution.units) {
        if (unit.verdict !== "APPROVE") continue;
        approvals++;
        if (unit.condition !== null) conditionalApprovals++;
      }
    }
    results.push({ id: smokeCase.id, hits, runs, errors, passed: hits >= requiredHits });
  }
  return { cases: results, approvals, conditionalApprovals, passed: results.every((r) => r.passed) };
}

/** R19・R22: 実行失敗が 1 回でもあれば 2、不合格があれば 1、すべて合格なら 0。 */
export function exitCodeFor(report: SmokeReport): number {
  if (report.cases.some((c) => c.errors.length > 0)) return EXIT_RUN_ERROR;
  return report.passed ? EXIT_PASSED : EXIT_FAILED;
}

export function formatReport(report: SmokeReport): string {
  const lines = report.cases.flatMap((c) => [
    `${c.passed ? "合格" : "不合格"}  ${c.id}  予想どおり ${c.hits}/${c.runs}${c.errors.length > 0 ? `  実行失敗 ${c.errors.length}` : ""}`,
    ...c.errors.map((e) => `    失敗: ${e.replaceAll("\n", " / ")}`),
  ]);
  const rate = report.approvals === 0 ? "-" : `${Math.round((report.conditionalApprovals / report.approvals) * 100)}%`;
  lines.push("", `賛成のうち付帯条件付き: ${report.conditionalApprovals}/${report.approvals}（${rate}）`);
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
  const apiKey = process.env["GEMINI_API_KEY"];
  if (apiKey === undefined || apiKey === "") {
    console.error("環境変数 GEMINI_API_KEY がありません。");
    process.exit(EXIT_RUN_ERROR);
  }
  const path = process.argv[2] ?? fileURLToPath(new URL("../../eval/cases/smoke.json", import.meta.url));
  const cases = JSON.parse(readFileSync(path, "utf8")) as SmokeCase[];
  const report = await runSmoke(cases, createGeminiScorer({ generate: geminiGenerate(apiKey) }));
  console.log(formatReport(report));
  process.exitCode = exitCodeFor(report);
}
