import assert from "node:assert/strict";
import { test } from "node:test";

import { InvalidUnitReport, parseUnitReport } from "./schema.ts";

test("R6: 採点が -5〜+5 の整数でなければ InvalidUnitReport", () => {
  for (const score of [1.5, 6, -6, "3", undefined, Number.NaN]) {
    assert.throws(
      () => parseUnitReport({ score, reasoning: "理由", condition: "" }),
      InvalidUnitReport,
      String(score),
    );
  }
  assert.throws(() => parseUnitReport(null), InvalidUnitReport);
  assert.throws(
    () => parseUnitReport({ score: 1, reasoning: 3, condition: "" }),
    InvalidUnitReport,
  );
});

test("R6: 範囲の両端は受け入れる", () => {
  assert.equal(parseUnitReport({ score: -5, reasoning: "理由", condition: "" }).score, -5);
  assert.equal(parseUnitReport({ score: 5, reasoning: "理由", condition: "" }).score, 5);
});

test("R7: 付帯条件が空文字・空白・null・欠落なら null、それ以外は前後の空白を落とす", () => {
  for (const condition of ["", "   ", null, undefined]) {
    assert.equal(parseUnitReport({ score: 1, reasoning: "理由", condition }).condition, null);
  }
  assert.equal(
    parseUnitReport({ score: 1, reasoning: "理由", condition: " 手順を用意する " }).condition,
    "手順を用意する",
  );
});
