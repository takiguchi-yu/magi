import assert from "node:assert/strict";
import { test } from "node:test";

import { isFullyVisible } from "./reveal.ts";

const view = { top: 0, bottom: 664 };

test("D24: 上端と下端がちょうど収まっていれば、全部見えている", () => {
  assert.equal(isFullyVisible({ top: 0, bottom: 664 }, view), true);
  assert.equal(isFullyVisible({ top: 78, bottom: 488 }, view), true);
});

test("D23・D26: 上か下が 1px でも欠けていれば、見えていない", () => {
  assert.equal(isFullyVisible({ top: -1, bottom: 400 }, view), false);
  assert.equal(isFullyVisible({ top: 300, bottom: 665 }, view), false);
});

test("D23: 見える範囲より大きいものは、見えていない", () => {
  assert.equal(isFullyVisible({ top: -10, bottom: 700 }, view), false);
});

test("D23: キーボードで見える範囲がずれていれば、その範囲で判定する", () => {
  const withKeyboard = { top: 300, bottom: 640 };
  assert.equal(isFullyVisible({ top: 78, bottom: 488 }, withKeyboard), false);
  assert.equal(isFullyVisible({ top: 310, bottom: 600 }, withKeyboard), true);
});
