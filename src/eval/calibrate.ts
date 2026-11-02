// 較正。ユーザーが書いた議案を 1 回ずつ採決し、ユニットごとの賛成率・予想との一致度・相関を出して、閾値を提案する。
// 閾値は自動では変えない（決めるのは人。ADR 0001）。仕様は .scratch/phase1/calibration-runner.md。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import type { Scorer } from "../council.ts";
import { loadDotEnv } from "../env.ts";
import { MIN_THRESHOLD } from "../judge.ts";
import { createGeminiScorer, geminiGenerate } from "../llm/gemini.ts";
import { SCORE_MAX, type UnitId } from "../schema.ts";
import { UNITS, type Unit } from "../units.ts";
import { runSmoke, type RunRecord, type SmokeCase } from "./smoke.ts";
import { cohenKappa, pearson, type Sign } from "./stats.ts";

export const KAPPA_PASS = 0.4;
export const RATE_MIN = 0.3;
export const RATE_MAX = 0.7;
export const CORRELATION_WARN = 0.5;

export interface ThresholdMetrics {
  threshold: number;
  approvalRate: number;
  agreement: number;
  kappa: number | null;
}

export interface UnitMetrics {
  id: UnitId;
  /** 今の閾値での指標（R2・R3）。 */
  current: ThresholdMetrics;
  /** 初期閾値 +1 での指標。指示文の効果を閾値の効果と切り分けるため、今の閾値によらず出す（R12）。 */
  baseline: ThresholdMetrics;
  /** 今の閾値で賛成率が 30〜70% に入っているか（R2）。 */
  inRange: boolean;
  /** 今の閾値で κ が 0.4 以上か（R3・R4）。 */
  kappaPassed: boolean;
  /** 賛成率を 70% 以下にする最小の閾値（R5）。最大の閾値でも 70% を超えるなら null。 */
  suggested: ThresholdMetrics | null;
  /** 閾値では 30〜70% に入らないときの案内（R6）。 */
  note?: string;
}

export interface Correlation {
  pair: [UnitId, UnitId];
  r: number | null;
  warn: boolean;
}

export interface CalibrationReport {
  cases: number;
  judged: number;
  /** 採決に失敗した議案と理由（R9）。 */
  failures: { caseId: string; error: string }[];
  aborted?: string;
  units: UnitMetrics[];
  correlations: Correlation[];
  approvals: number;
  conditionalApprovals: number;
  /** 採点に使ったモデルごとの回数（R13）。 */
  modelCounts: Record<string, number>;
}

const toSign = (score: number, threshold: number): Sign => (score >= threshold ? "+" : "-");

function metricsAt(
  scores: readonly number[],
  expected: readonly Sign[],
  threshold: number,
): ThresholdMetrics {
  const verdicts = scores.map((s) => toSign(s, threshold));
  return {
    threshold,
    approvalRate: verdicts.filter((v) => v === "+").length / verdicts.length,
    agreement: verdicts.filter((v, i) => v === expected[i]).length / verdicts.length,
    kappa: cohenKappa(expected, verdicts),
  };
}

/** R2〜R9・R12・R13: 採決の記録から指標を集計し、閾値を提案する。 */
export function analyzeCalibration(
  cases: readonly SmokeCase[],
  records: readonly RunRecord[],
  units: readonly Unit[] = UNITS,
  aborted?: string,
): CalibrationReport {
  const expectedOf = new Map(cases.map((c) => [c.id, c.expected]));
  const judged = records.filter((r) => r.resolution !== undefined);
  const scoresOf = (id: UnitId): number[] =>
    judged.map((r) => r.resolution!.units.find((u) => u.id === id)!.score);

  const unitMetrics =
    judged.length === 0
      ? []
      : units.map((unit): UnitMetrics => {
          const scores = scoresOf(unit.id);
          const expected = judged.map((r) => expectedOf.get(r.caseId)![unit.id]);
          const current = metricsAt(scores, expected, unit.threshold);
          let suggested: ThresholdMetrics | null = null;
          for (let t = MIN_THRESHOLD; t <= SCORE_MAX; t++) {
            const m = metricsAt(scores, expected, t);
            if (m.approvalRate <= RATE_MAX) {
              suggested = m;
              break;
            }
          }
          const tooLow = suggested !== null && suggested.approvalRate < RATE_MIN;
          return {
            id: unit.id,
            current,
            baseline: metricsAt(scores, expected, MIN_THRESHOLD),
            inRange: current.approvalRate >= RATE_MIN && current.approvalRate <= RATE_MAX,
            kappaPassed: current.kappa !== null && current.kappa >= KAPPA_PASS,
            suggested,
            ...(suggested === null
              ? {
                  note: `閾値を +${SCORE_MAX} にしても賛成率が ${RATE_MAX * 100}% を超える（価値軸か指示文を見直す）`,
                }
              : tooLow
                ? {
                    note: `閾値では ${RATE_MIN * 100}〜${RATE_MAX * 100}% に入らない（価値軸か指示文を見直す）`,
                  }
                : {}),
          };
        });

  const pairs: [UnitId, UnitId][] = [
    ["LOGIC", "GUARDIAN"],
    ["GUARDIAN", "VISIONARY"],
    ["LOGIC", "VISIONARY"],
  ];
  const correlations =
    judged.length === 0
      ? []
      : pairs.map(([a, b]): Correlation => {
          const r = pearson(scoresOf(a), scoresOf(b));
          return { pair: [a, b], r, warn: r !== null && Math.abs(r) > CORRELATION_WARN };
        });

  let approvals = 0;
  let conditionalApprovals = 0;
  const modelCounts: Record<string, number> = {};
  for (const record of judged) {
    for (const unit of record.resolution!.units) {
      const model = unit.model ?? "不明";
      modelCounts[model] = (modelCounts[model] ?? 0) + 1;
      if (unit.verdict !== "APPROVE") continue;
      approvals++;
      if (unit.condition !== null) conditionalApprovals++;
    }
  }

  return {
    cases: cases.length,
    judged: judged.length,
    failures: records
      .filter((r) => r.error !== undefined)
      .map((r) => ({ caseId: r.caseId, error: r.error! })),
    ...(aborted === undefined ? {} : { aborted }),
    units: unitMetrics,
    correlations,
    approvals,
    conditionalApprovals,
    modelCounts,
  };
}

/** 失敗か中断があって、指標が一部の議案だけで計算されているか（R9）。 */
export const isPartial = (report: CalibrationReport): boolean =>
  report.failures.length > 0 || report.aborted !== undefined || report.judged < report.cases;

/** R10: 実行失敗か中断があれば 2、全ユニットが κ 合格かつ賛成率 30〜70% なら 0、それ以外は 1。 */
export function calibrationExitCode(report: CalibrationReport): number {
  if (isPartial(report) || report.judged === 0) return 2;
  return report.units.every((u) => u.kappaPassed && u.inRange) ? 0 : 1;
}

/** R1: 各議案を 1 回ずつ採決する。失敗と中断の扱いは動作確認と同じ（R9）。 */
export async function runCalibration(
  cases: readonly SmokeCase[],
  scorer: Scorer,
  units: readonly Unit[] = UNITS,
  onRun: (record: RunRecord) => void = () => {},
): Promise<CalibrationReport> {
  const records: RunRecord[] = [];
  const smoke = await runSmoke(cases, scorer, units, 1, 1, (record) => {
    records.push(record);
    onRun(record);
  });
  return analyzeCalibration(cases, records, units, smoke.aborted);
}

export const CASES_GUIDE = `eval/cases/calibration.json に、eval/cases/smoke.json と同じ形で、実際に迷った判断を議案の形で書いてください。
各議案に id（重複させない）と、3 ユニット（LOGIC・GUARDIAN・VISIONARY）の予想の符号（半角の "+" か "-"）を付けます。
個人情報・機密・固有名・金額・社名は書かないでください。`;

export type LoadResult = { ok: true; cases: SmokeCase[] } | { ok: false; message: string };

/** R11: 議案のファイルを読み、形を検査する。API を呼ぶ前に誤りを止めるため。 */
export function loadCalibrationCases(path: string, units: readonly Unit[] = UNITS): LoadResult {
  const fail = (reason: string): LoadResult => ({
    ok: false,
    message: `${reason}\n\n${CASES_GUIDE}`,
  });
  if (!existsSync(path)) return fail(`${path} がありません。`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return fail(
      `${path} を JSON として読めません: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!Array.isArray(raw) || raw.length === 0)
    return fail("議案の配列が空か、配列になっていません。");
  const seen = new Set<string>();
  for (const [i, item] of raw.entries()) {
    const c = item as Partial<SmokeCase> | null;
    const where = `${i + 1} 件目${typeof c?.id === "string" ? `（${c.id}）` : ""}`;
    if (typeof c?.id !== "string" || c.id === "") return fail(`${where}: id がありません。`);
    if (seen.has(c.id)) return fail(`${where}: id が重複しています。`);
    seen.add(c.id);
    if (typeof c.proposition !== "string" || c.proposition.trim() === "")
      return fail(`${where}: 議案（proposition）がありません。`);
    for (const unit of units) {
      const sign = (c.expected as Record<string, unknown> | undefined)?.[unit.id];
      if (sign !== "+" && sign !== "-")
        return fail(
          `${where}: ${unit.id} の予想の符号が半角の "+" か "-" ではありません（${JSON.stringify(sign)}）。`,
        );
    }
  }
  return { ok: true, cases: raw as SmokeCase[] };
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const fmtKappa = (k: number | null): string => (k === null ? "計算できない" : k.toFixed(2));
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

export function formatCalibration(report: CalibrationReport): string {
  const partial = isPartial(report);
  const lines = [`採決できた議案: ${report.judged}/${report.cases}`];
  if (partial) {
    lines.push(
      "※ 失敗か中断があったため、以下は一部の議案だけで計算した仮の値。閾値の提案は出さない。",
    );
    for (const f of report.failures)
      lines.push(`  失敗: ${f.caseId}: ${f.error.replaceAll("\n", " / ")}`);
    if (report.aborted !== undefined)
      lines.push(`  中断: ${report.aborted.replaceAll("\n", " / ")}`);
  }
  for (const u of report.units) {
    const c = u.current;
    const b = u.baseline;
    lines.push(
      "",
      `${u.id}（今の閾値 ${signed(c.threshold)}）`,
      `  今の閾値: 賛成率 ${pct(c.approvalRate)}${u.inRange ? "" : `（${RATE_MIN * 100}〜${RATE_MAX * 100}% の外）`}、一致 ${pct(c.agreement)}、κ ${fmtKappa(c.kappa)}${u.kappaPassed ? "" : `（${KAPPA_PASS} 未満）`}`,
      `  初期閾値 ${signed(b.threshold)}: 賛成率 ${pct(b.approvalRate)}、一致 ${pct(b.agreement)}、κ ${fmtKappa(b.kappa)}`,
    );
    if (!partial && u.suggested !== null && u.suggested.threshold !== c.threshold) {
      const s = u.suggested;
      lines.push(
        `  提案: 閾値 ${signed(s.threshold)} なら賛成率 ${pct(s.approvalRate)}、一致 ${pct(s.agreement)}、κ ${fmtKappa(s.kappa)}`,
      );
    }
    if (!partial && u.note !== undefined) lines.push(`  ${u.note}`);
  }
  if (report.correlations.length > 0) {
    lines.push("", "ユニット間の採点の相関");
    for (const c of report.correlations) {
      const r = c.r === null ? "計算できない" : c.r.toFixed(2);
      lines.push(
        `  ${c.pair[0]} × ${c.pair[1]}: ${r}${c.warn ? `（絶対値が ${CORRELATION_WARN} を超える。価値軸の重なりを疑う）` : ""}`,
      );
    }
  }
  const rate = report.approvals === 0 ? "-" : pct(report.conditionalApprovals / report.approvals);
  lines.push(
    "",
    `賛成のうち付帯条件付き: ${report.conditionalApprovals}/${report.approvals}（${rate}）`,
  );
  const models = Object.entries(report.modelCounts);
  if (models.length > 0) {
    lines.push(
      `採点に使ったモデル: ${models.map(([m, n]) => `${m} ${n}`).join(" / ")}${models.length > 1 ? "（モデルが混ざっている。閾値を決める前に、1 つのモデルで回し直す）" : ""}`,
    );
  }
  lines.push("閾値は自動では変えない。変えるなら src/units.ts の threshold を直す（+1 以上）。");
  return lines.join("\n");
}

if (import.meta.main) {
  loadDotEnv();
  const path =
    process.argv[2] ?? fileURLToPath(new URL("../../eval/cases/calibration.json", import.meta.url));
  const loaded = loadCalibrationCases(path);
  if (!loaded.ok) {
    console.error(loaded.message);
    process.exit(2);
  }
  const apiKey = process.env["GEMINI_API_KEY"];
  if (apiKey === undefined || apiKey === "") {
    console.error(
      "環境変数 GEMINI_API_KEY がありません。リポジトリ直下の .env か環境変数に設定してください。",
    );
    process.exit(2);
  }
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const logPath = fileURLToPath(
    new URL(`../../eval/results/calibration-${stamp}.jsonl`, import.meta.url),
  );
  mkdirSync(dirname(logPath), { recursive: true });
  const report = await runCalibration(
    loaded.cases,
    createGeminiScorer({ generate: geminiGenerate(apiKey) }),
    UNITS,
    (record) => {
      appendFileSync(logPath, `${JSON.stringify(record)}\n`);
      console.error(
        `${record.caseId}: ${record.error ? `実行失敗（${record.error.split("\n").slice(-1)[0]}）` : "採決済み"}`,
      );
    },
  );
  console.log(formatCalibration(report));
  console.log(`採決ごとの記録: ${logPath}`);
  process.exitCode = calibrationExitCode(report);
}
