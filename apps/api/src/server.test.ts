import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_PORT, missingKeyMessage, resolvePort } from "./server.ts";

test("R11: GEMINI_API_KEY が無いか空なら、起動できない理由を返す", () => {
  assert.match(missingKeyMessage({}) ?? "", /GEMINI_API_KEY/);
  assert.match(missingKeyMessage({ GEMINI_API_KEY: "" }) ?? "", /GEMINI_API_KEY/);
  assert.equal(missingKeyMessage({ GEMINI_API_KEY: "dummy" }), undefined);
});

test("R12: MAGI_API_PORT があればそのポート、無ければ 8787", () => {
  assert.equal(DEFAULT_PORT, 8787);
  assert.equal(resolvePort({}), 8787);
  assert.equal(resolvePort({ MAGI_API_PORT: "" }), 8787);
  assert.equal(resolvePort({ MAGI_API_PORT: "9000" }), 9000);
});

test("R18: MAGI_API_PORT が 1〜65535 の整数でなければエラー", () => {
  for (const raw of ["0", "65536", "80.5", "abc"]) {
    assert.throws(() => resolvePort({ MAGI_API_PORT: raw }), /MAGI_API_PORT/, raw);
  }
});
