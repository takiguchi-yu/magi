// 画面の外にある部分を、自動のスクロールで見せる（.scratch/web-design/spec.md の D23〜D28）。
// いつ・どこを見せるかはフォーム（apps/web/app/resolution-form.tsx）が決め、ここは「欠けているか」の判定と動かし方を持つ。

/** 縦の範囲。上端と下端は、レイアウトビューポートの上端から測る（getBoundingClientRect と同じ） */
export interface VerticalRange {
  top: number;
  bottom: number;
}

/** 範囲が、見えている範囲に上から下まで収まっているか。 */
export function isFullyVisible(target: VerticalRange, view: VerticalRange): boolean {
  return target.top >= view.top && target.bottom <= view.bottom;
}

/** 今見えている範囲。キーボードが覆う分は window.innerHeight から引かれないことがあるので、visualViewport で測る。 */
function visibleRange(): VerticalRange {
  const viewport = window.visualViewport;
  if (viewport === null) return { top: 0, bottom: window.innerHeight };
  return { top: viewport.offsetTop, bottom: viewport.offsetTop + viewport.height };
}

/**
 * first の上端から last の下端までが欠けていれば、first を block の位置に合わせてスクロールする。全部見えていれば動かさない。
 * 動きを減らす設定の端末では、滑らかに動かさず一瞬で移す。
 */
export function reveal(first: Element, last: Element, block: "start" | "end"): void {
  // 前の自動スクロールが途中なら止める。止めないと、いま見えていても、そのあと画面の外へ流れていく
  window.scrollTo({ top: window.scrollY, behavior: "instant" });
  const target = {
    top: first.getBoundingClientRect().top,
    bottom: last.getBoundingClientRect().bottom,
  };
  if (isFullyVisible(target, visibleRange())) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  first.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block });
}
