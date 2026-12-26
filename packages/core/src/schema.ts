// MAGI の型定義。CLI と将来の Web 画面で共有する。用語は GLOSSARY.md に従う。

export type UnitId = "LOGIC" | "GUARDIAN" | "VISIONARY";
export type Verdict = "APPROVE" | "DENY";
export type Decision = "PASSED" | "REJECTED";
export type VotingRule = "MAJORITY" | "UNANIMOUS";

export const SCORE_MIN = -5;
export const SCORE_MAX = 5;

/** ユニットの採点役（LLM）が返す内容。賛否は含まない（ADR 0001）。 */
export interface UnitReport {
  score: number;
  reasoning: string;
  condition: string | null;
  /** 採点したモデル。採点役が分かる場合だけ入る（R30）。 */
  model?: string;
}

/** 採点に閾値を当てて判定したユニット。 */
export interface JudgedUnit extends UnitReport {
  id: UnitId;
  threshold: number;
  verdict: Verdict;
}

/** 決議。CLI の --json はこの形をそのまま出す。 */
export interface Resolution {
  proposition: string;
  voting_rule: VotingRule;
  final_decision: Decision;
  user_conditions: string[];
  units: JudgedUnit[];
}

export class InvalidUnitReport extends Error {
  readonly raw: unknown;
  constructor(message: string, raw: unknown) {
    super(message);
    this.name = "InvalidUnitReport";
    this.raw = raw;
  }
}

/** 採点役の構造化出力に渡す JSON Schema。範囲の強制は保証されないので parseUnitReport でも検査する。 */
export const UNIT_REPORT_JSON_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "integer", minimum: SCORE_MIN, maximum: SCORE_MAX },
    reasoning: { type: "string" },
    condition: { type: "string" },
  },
  required: ["score", "reasoning", "condition"],
} as const;

/** 採点役の出力を検査して UnitReport にする（R6・R7）。 */
export function parseUnitReport(raw: unknown): UnitReport {
  if (typeof raw !== "object" || raw === null) {
    throw new InvalidUnitReport("出力がオブジェクトではない", raw);
  }
  const { score, reasoning, condition } = raw as Record<string, unknown>;
  if (
    typeof score !== "number" ||
    !Number.isInteger(score) ||
    score < SCORE_MIN ||
    score > SCORE_MAX
  ) {
    throw new InvalidUnitReport(
      `採点が ${SCORE_MIN}〜${SCORE_MAX} の整数ではない: ${String(score)}`,
      raw,
    );
  }
  if (typeof reasoning !== "string") {
    throw new InvalidUnitReport("理由が文字列ではない", raw);
  }
  if (condition !== null && condition !== undefined && typeof condition !== "string") {
    throw new InvalidUnitReport("付帯条件が文字列ではない", raw);
  }
  const trimmed = typeof condition === "string" ? condition.trim() : "";
  return { score, reasoning, condition: trimmed === "" ? null : trimmed };
}

/** 採点役の出力の文字列を JSON として読み、検査して UnitReport にする。空・JSON でない出力も InvalidUnitReport にする。 */
export function parseUnitReportText(text: string | null | undefined): UnitReport {
  if (text === undefined || text === null) throw new InvalidUnitReport("出力が空", text);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InvalidUnitReport("出力が JSON ではない", text);
  }
  return parseUnitReport(raw);
}
