import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { DEFAULT_ENV_PATH, loadDotEnv } from "./env.ts";

test("R23: .env の値を読み込み、既に設定された環境変数は上書きしない", (t) => {
  const path = join(mkdtempSync(join(tmpdir(), "magi-env-")), ".env");
  writeFileSync(path, "MAGI_TEST_FROM_FILE=file\nMAGI_TEST_BOTH=file\n");
  process.env["MAGI_TEST_BOTH"] = "shell";
  t.after(() => {
    delete process.env["MAGI_TEST_FROM_FILE"];
    delete process.env["MAGI_TEST_BOTH"];
  });

  assert.equal(loadDotEnv(path), true);
  assert.equal(process.env["MAGI_TEST_FROM_FILE"], "file");
  assert.equal(process.env["MAGI_TEST_BOTH"], "shell");
});

test("R23: 既定で読む .env はリポジトリ直下（pnpm-workspace.yaml と同じディレクトリ）", () => {
  assert.equal(DEFAULT_ENV_PATH.endsWith(".env"), true);
  assert.ok(existsSync(join(dirname(DEFAULT_ENV_PATH), "pnpm-workspace.yaml")));
});

test("R24: .env が無ければ環境変数を変えずに false を返す", () => {
  const path = join(mkdtempSync(join(tmpdir(), "magi-env-")), ".env");
  const before = { ...process.env };
  assert.equal(loadDotEnv(path), false);
  assert.deepEqual({ ...process.env }, before);
});
