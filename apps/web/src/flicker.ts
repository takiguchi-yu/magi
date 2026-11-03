// 採決中の点滅の予定（.scratch/web-design/spec.md の D4・D18〜D22）。採決を始めるたびに乱数で作り、
// 画面はこの予定から CSS のキーフレームを作って 3 枚のパネルに当てる。
// 明るい光は WCAG 2.3.1 の閃光に当たるので、光り始めの間隔の下限で、どの 1 秒の変化の回数も上限に収める（D22）。

export type FlickerPosition = "top" | "left" | "right";
export type FlickerKind = "lit" | "dim";

/** パネルが明るい光（lit）かほのかなちらつき（dim）になる区間。start 以上 end 未満（秒）。 */
export interface FlickerSegment {
  start: number;
  end: number;
  kind: FlickerKind;
}

export interface FlickerPlan {
  /** 1 周の長さ（秒）。採決が続く間はくり返す */
  period: number;
  segments: Record<FlickerPosition, FlickerSegment[]>;
}

export const POSITIONS: readonly FlickerPosition[] = ["top", "left", "right"];

/**
 * テンポ。時間の決まりごとをまとめて伸ばす倍率で、大きいほどゆったりする
 * （2026-11-04 に「点滅はもっとゆっくりでも良い」で 1.0 から 1.5 にした）。
 */
export const TEMPO = 1.5;

const firstMax = 1.0 * TEMPO;
const gapMax = 2.0 * TEMPO;
const lit = 0.375 * TEMPO;

/** 予定の決まりごと（D19〜D21）。秒で書く */
export const FLICKER_RULES = {
  period: 20 * TEMPO,
  lit,
  gapMin: 1.25 * TEMPO,
  gapMax,
  firstMin: 0.4 * TEMPO,
  firstMax,
  dimOn: 0.15 * TEMPO,
  dimOff: 0.15 * TEMPO,
  dimFirstMin: 0.2 * TEMPO,
  dimFirstMax: 1.5 * TEMPO,
  dimBurstMin: 2,
  dimBurstMax: 4,
  dimGapMin: 1.5 * TEMPO,
  dimGapMax: 4.0 * TEMPO,
  dimMargin: 0.15 * TEMPO,
  /** この時刻までに光り終える 3 枚同時の光を入れる（D20） */
  tripleBy: 4 * TEMPO,
  /**
   * この時刻までに光り終える 1 枚だけ・2 枚同時の光を入れる（D20）。最初の 3 回の光が必ず光り終える時刻
   * （最初の光の遅いほうの端 + 間隔の上限 × 2 + 光の長さ）にして、3 枚同時と合わせて 3 種類が入るようにする
   */
  varietyBy: firstMax + 2 * gapMax + lit,
} as const;

type Random = () => number;

const between = (random: Random, min: number, max: number): number => min + random() * (max - min);
const pick = <T>(random: Random, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)]!;

/** 明るい光の光り始めの時刻を並べる（D19）。周期の継ぎ目の間隔も gapMin 以上にする。 */
function brightStarts(random: Random): number[] {
  const r = FLICKER_RULES;
  const first = between(random, r.firstMin, r.firstMax);
  const last = Math.min(r.period - r.lit, r.period + first - r.gapMin);
  const starts = [first];
  for (;;) {
    const next = starts.at(-1)! + between(random, r.gapMin, r.gapMax);
    if (next > last) return starts;
    starts.push(next);
  }
}

/** 3 枚から作れる組み合わせ（1 枚だけ 3 通り・2 枚同時 3 通り・3 枚同時 1 通り） */
const GROUPS: readonly (readonly FlickerPosition[])[] = [
  ["top"],
  ["left"],
  ["right"],
  ["top", "left"],
  ["top", "right"],
  ["left", "right"],
  ["top", "left", "right"],
];
const sameGroup = (a: readonly FlickerPosition[], b: readonly FlickerPosition[] | undefined) =>
  b !== undefined && a.length === b.length && a.every((p) => b.includes(p));

/**
 * 1 枚だけ・2 枚同時・3 枚同時の割り当てを無作為に選ぶ。無作為に選ぶ分は直前と違う組み合わせにする
 * （早いうちの決め打ち（assignGroups）は前後を見ないので、続けて同じになることはある）。
 * 候補の一覧から選ぶので、random が定数を返しても終わる。
 */
function randomGroup(
  random: Random,
  previous: readonly FlickerPosition[] | undefined,
): FlickerPosition[] {
  const size = random() < 0.55 ? 1 : random() < 0.75 ? 2 : 3;
  const sized = GROUPS.filter((g) => g.length === size && !sameGroup(g, previous));
  const candidates = sized.length > 0 ? sized : GROUPS.filter((g) => !sameGroup(g, previous));
  return [...pick(random, candidates)];
}

function groupOfSize(random: Random, size: 1 | 2 | 3): FlickerPosition[] {
  return [...POSITIONS].sort(() => random() - 0.5).slice(0, size);
}

/** D20: 早いうちに 3 枚同時、1 枚だけ、2 枚同時が出るように、いくつかの光の組み合わせを決め打ちする。 */
function assignGroups(random: Random, starts: readonly number[]): FlickerPosition[][] {
  const r = FLICKER_RULES;
  const groups: FlickerPosition[][] = [];
  for (const [i] of starts.entries()) groups.push(randomGroup(random, groups[i - 1]));
  // varietyBy は最悪の時刻ちょうどなので、浮動小数の丸めで漏れないよう少しだけ余裕を見る
  const early = (by: number) => starts.flatMap((s, i) => (s + r.lit <= by + 1e-9 ? [i] : []));
  const triple = pick(random, early(r.tripleBy));
  groups[triple] = [...POSITIONS];
  const rest = early(r.varietyBy).filter((i) => i !== triple);
  const solo = pick(random, rest);
  const pair = pick(
    random,
    rest.filter((i) => i !== solo),
  );
  groups[solo] = groupOfSize(random, 1);
  groups[pair] = groupOfSize(random, 2);
  return groups;
}

/** D21: 明るい光と離した位置に、ほのかなちらつきの続きを置いていく。 */
function dimSegments(random: Random, lit: readonly FlickerSegment[]): FlickerSegment[] {
  const r = FLICKER_RULES;
  const out: FlickerSegment[] = [];
  let at = between(random, r.dimFirstMin, r.dimFirstMax);
  for (;;) {
    const count = r.dimBurstMin + Math.floor(random() * (r.dimBurstMax - r.dimBurstMin + 1));
    const length = count * (r.dimOn + r.dimOff) - r.dimOff;
    const clash = lit.find((s) => at - r.dimMargin < s.end && s.start < at + length + r.dimMargin);
    if (clash !== undefined) {
      // 浮動小数の丸めで同じ明るい光とまた重なると判定されないよう、少しだけ余分に後ろへずらす
      at = clash.end + r.dimMargin + 1e-6;
      continue;
    }
    if (at + length > r.period) return out;
    for (let k = 0; k < count; k++) {
      const start = at + k * (r.dimOn + r.dimOff);
      out.push({ start, end: start + r.dimOn, kind: "dim" });
    }
    at += length + between(random, r.dimGapMin, r.dimGapMax);
  }
}

/** 点滅の予定を乱数で作る（D18〜D21）。random は 0 以上 1 未満を返す関数（Math.random か種付きの乱数）。 */
export function createFlickerPlan(random: Random): FlickerPlan {
  const r = FLICKER_RULES;
  const starts = brightStarts(random);
  const groups = assignGroups(random, starts);
  const segments = {} as Record<FlickerPosition, FlickerSegment[]>;
  for (const position of POSITIONS) {
    const lit = starts.flatMap((start, i) =>
      groups[i]!.includes(position) ? [{ start, end: start + r.lit, kind: "lit" as const }] : [],
    );
    segments[position] = [...lit, ...dimSegments(random, lit)].sort((a, b) => a.start - b.start);
  }
  return { period: r.period, segments };
}

const STYLE: Record<FlickerKind | "dark", string> = {
  dark: "background: var(--idle); color: var(--orange);",
  dim: "background: var(--flicker); color: var(--flicker-text);",
  lit: "background: var(--orange); color: var(--ink);",
};

/**
 * 予定から、パネルごとのキーフレームの CSS を作る。名前は `${name}-${position}`。
 * 各キーフレームの色は、steps(1, end) で次のキーフレームまで保たれる前提で書く。
 */
export function flickerKeyframes(plan: FlickerPlan, name: string): string {
  const pct = (t: number) => `${((t / plan.period) * 100).toFixed(3)}%`;
  return POSITIONS.map((position) => {
    const frames = [`0% { ${STYLE.dark} }`];
    for (const s of plan.segments[position]) {
      frames.push(`${pct(s.start)} { ${STYLE[s.kind]} }`, `${pct(s.end)} { ${STYLE.dark} }`);
    }
    frames.push(`100% { ${STYLE.dark} }`);
    return `@keyframes ${name}-${position} { ${frames.join(" ")} }`;
  }).join("\n");
}

/** 相対輝度。暗い色・ほのかなちらつき・明るい光（globals.css の --idle・--flicker・--orange） */
const LUMINANCE: Record<FlickerKind | "dark", number> = { dark: 0.0216, dim: 0.1085, lit: 0.4253 };

/**
 * D22 の確かめに使う。相対輝度の差が 0.1 以上になる変化の時刻（ミリ秒）を、horizon ミリ秒ぶん返す。
 * 同じ瞬間に変わるパネルは、視野の明るさの 1 回の変化としてまとめる。
 */
export function brightnessChanges(plan: FlickerPlan, horizon: number): number[] {
  const period = Math.round(plan.period * 1000);
  const levels = POSITIONS.map((position) => {
    const level = new Float64Array(period).fill(LUMINANCE.dark);
    for (const s of plan.segments[position])
      level.fill(LUMINANCE[s.kind], Math.round(s.start * 1000), Math.round(s.end * 1000));
    return level;
  });
  const out: number[] = [];
  for (let t = 1; t < horizon; t++) {
    if (levels.some((level) => Math.abs(level[t % period]! - level[(t - 1) % period]!) >= 0.1))
      out.push(t);
  }
  return out;
}

/** 1 秒の窓に入る時刻の数の最大。 */
export function maxPerSecond(times: readonly number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  let max = 0;
  for (let i = 0, j = 0; i < sorted.length; i++) {
    while (j < sorted.length && sorted[j]! < sorted[i]! + 1000) j++;
    max = Math.max(max, j - i);
  }
  return max;
}
