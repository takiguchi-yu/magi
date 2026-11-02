// 較正で使う統計の計算。純粋関数だけを置く。

export type Sign = "+" | "-";

/**
 * Cohen の κ（2 値）。偶然の一致を差し引いた一致度。
 * 両方が同じ 1 つの符号だけで偶然の一致が 1 になると定まらないので、null を返す（較正 R4）。
 */
export function cohenKappa(a: readonly Sign[], b: readonly Sign[]): number | null {
  if (a.length !== b.length || a.length === 0)
    throw new Error("κ には同じ長さで 1 件以上の符号の列が要る");
  const n = a.length;
  const observed = a.filter((sign, i) => sign === b[i]).length / n;
  const pa = a.filter((sign) => sign === "+").length / n;
  const pb = b.filter((sign) => sign === "+").length / n;
  const expected = pa * pb + (1 - pa) * (1 - pb);
  if (expected === 1) return null;
  return (observed - expected) / (1 - expected);
}

/** ピアソンの相関係数。どちらかの分散が 0 なら定まらないので null を返す（較正 R7）。 */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  if (x.length !== y.length || x.length === 0)
    throw new Error("相関には同じ長さで 1 件以上の数の列が要る");
  const n = x.length;
  const mx = x.reduce((sum, v) => sum + v, 0) / n;
  const my = y.reduce((sum, v) => sum + v, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0 || vy === 0) return null;
  return cov / Math.sqrt(vx * vy);
}
