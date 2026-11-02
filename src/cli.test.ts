import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { NOTICE_MARKER, PRIVACY_NOTICE, run, type CliDeps } from "./cli.ts";
import type { Scorer } from "./council.ts";

const scores: Record<string, { score: number; condition: string }> = {
  LOGIC: { score: 2, condition: "" },
  GUARDIAN: { score: 1, condition: "切り戻し手順を用意する" },
  VISIONARY: { score: -1, condition: "" },
};
const fakeScorer: Scorer = async (unit) => ({
  score: scores[unit.id]!.score,
  reasoning: `${unit.id} の理由`,
  condition: scores[unit.id]!.condition || null,
  model: unit.id === "VISIONARY" ? "gemini-3.6-flash" : "gemini-3.8-flash",
});

/** noticeShown が true（既定）なら、初回の注意を表示済みの状態から始める。 */
function harness(overrides: Partial<CliDeps> = {}, noticeShown = true) {
  const out: string[] = [];
  const err: string[] = [];
  let scorerCreated = 0;
  const deps: CliDeps = {
    env: { GEMINI_API_KEY: "dummy" },
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    createScorer: () => {
      scorerCreated++;
      return fakeScorer;
    },
    configDir: mkdtempSync(join(tmpdir(), "magi-test-")),
    color: false,
    ...overrides,
  };
  if (noticeShown) writeFileSync(join(deps.configDir, NOTICE_MARKER), "shown");
  return { deps, out, err, scorerCreated: () => scorerCreated };
}

test("R12: 各ユニットの採点・判定・理由・付帯条件と決議を表示する", async () => {
  const h = harness();
  assert.equal(await run(["自作処理を置き換える"], h.deps), 0);
  const text = h.out.join("\n");
  for (const expected of [
    "MELCHIOR-1",
    "BALTHASAR-2",
    "CASPER-3",
    "VISIONARY / gemini-3.6-flash",
    "採点 +2",
    "反対",
    "GUARDIAN の理由",
    "決議: 可決",
    "切り戻し手順を用意する",
  ]) {
    assert.ok(text.includes(expected), expected);
  }
});

test("R13: --json なら標準出力は決議の JSON だけ", async () => {
  const h = harness();
  assert.equal(await run(["--json", "議案"], h.deps), 0);
  assert.equal(h.out.length, 1);
  const parsed = JSON.parse(h.out[0]!);
  assert.equal(parsed.final_decision, "PASSED");
  assert.equal(parsed.units[2].model, "gemini-3.6-flash"); // R30
  assert.deepEqual(parsed.user_conditions, ["切り戻し手順を用意する"]);
});

test("R14: --unanimous で全会一致、指定が無ければ過半数", async () => {
  const unanimous = harness();
  await run(["--json", "--unanimous", "議案"], unanimous.deps);
  const u = JSON.parse(unanimous.out[0]!);
  assert.equal(u.voting_rule, "UNANIMOUS");
  assert.equal(u.final_decision, "REJECTED");

  const majority = harness();
  await run(["--json", "議案"], majority.deps);
  assert.equal(JSON.parse(majority.out[0]!).voting_rule, "MAJORITY");
});

test("R15: 議案が空なら使い方を標準エラーに出し、終了コード 2", async () => {
  for (const argv of [[], ["   "], ["--json"]]) {
    const h = harness();
    assert.equal(await run(argv, h.deps), 2, JSON.stringify(argv));
    assert.match(h.err.join("\n"), /使い方/);
    assert.equal(h.scorerCreated(), 0);
  }
});

test("R16: GEMINI_API_KEY が無ければ API を呼ばずに終了コード 1", async () => {
  const h = harness({ env: {} });
  assert.equal(await run(["議案"], h.deps), 1);
  assert.match(h.err.join("\n"), /GEMINI_API_KEY/);
  assert.equal(h.scorerCreated(), 0);
});

test("R17: 初回は注意を出して印を残し、議案を送らずに終了コード 1。2 回目からは送る", async () => {
  const first = harness({}, false);
  assert.equal(await run(["議案"], first.deps), 1);
  assert.ok(first.err.includes(PRIVACY_NOTICE));
  assert.equal(first.scorerCreated(), 0);
  assert.equal(first.out.length, 0);
  assert.ok(existsSync(join(first.deps.configDir, NOTICE_MARKER)));

  const second = harness({ configDir: first.deps.configDir }, false);
  assert.equal(await run(["議案"], second.deps), 0);
  assert.ok(!second.err.includes(PRIVACY_NOTICE));
  assert.equal(second.scorerCreated(), 1);
});

test("採点に失敗したら、エラーを標準エラーに出して終了コード 1", async () => {
  const h = harness({
    createScorer: () => async () => {
      throw new Error("通信エラー");
    },
  });
  assert.equal(await run(["議案"], h.deps), 1);
  assert.match(h.err.join("\n"), /通信エラー/);
  assert.equal(h.out.length, 0);
});
