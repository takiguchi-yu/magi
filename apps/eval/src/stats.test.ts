import assert from "node:assert/strict";
import { test } from "node:test";

import { cohenKappa, pearson } from "./stats.ts";

test("R3: κ は偶然の一致を差し引く（一致 75%・偶然 50% なら 0.5）", () => {
  // 予想の + は 50%、判定の + は 25%。偶然の一致は 0.5×0.25 + 0.5×0.75 = 0.5
  assert.equal(cohenKappa(["+", "+", "-", "-"], ["+", "-", "-", "-"]), 0.5);
});

test("R3: κ は完全一致で 1、片方だけが 1 つの符号なら 0", () => {
  assert.equal(cohenKappa(["+", "-", "+"], ["+", "-", "+"]), 1);
  assert.equal(cohenKappa(["+", "-", "+", "-"], ["+", "+", "+", "+"]), 0);
});

test("R4: 両方が同じ 1 つの符号だけなら κ は定まらず null", () => {
  assert.equal(cohenKappa(["+", "+"], ["+", "+"]), null);
});

test("R7: ピアソン相関は正比例で 1、逆比例で -1、分散 0 なら null", () => {
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
  assert.equal(pearson([1, 2, 3], [3, 2, 1]), -1);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
});

test("長さが違うか空の列はエラー", () => {
  assert.throws(() => cohenKappa([], []));
  assert.throws(() => pearson([1], [1, 2]));
});
