import assert from "node:assert/strict";
import { test } from "node:test";

import { jstDay, networkOf, nextJstMidnight, take, type Tally, visitorKey } from "./quota.ts";

const limits = { perVisitor: 3, site: 10 };
const noon = Date.parse("2026-12-27T12:00:00+09:00");

/** visitors の順に 1 回ずつ数え、可否の一覧と最後の記録を返す。 */
function run(visitors: string[], now = noon, start?: Tally) {
  let tally = start;
  const results = visitors.map((visitor) => {
    const taken = take(tally, visitor, now, limits);
    tally = taken.tally;
    return taken.admission.ok ? "ok" : taken.admission.scope;
  });
  return { results, tally: tally! };
}

test("R1・R2: 同じ利用者は 1 日 3 回まで。4 回目は断り、数えない", () => {
  const { results, tally } = run(["a", "a", "a", "a", "b"]);
  assert.deepEqual(results, ["ok", "ok", "ok", "visitor", "ok"]);
  assert.deepEqual(tally, { day: "2026-12-27", total: 4, visitors: { a: 3, b: 1 } });
});

test("R3: サイト全体は 1 日 10 回まで。11 回目は、まだ使っていない利用者でも断る", () => {
  const { results } = run(["a", "a", "a", "b", "b", "b", "c", "c", "c", "d", "e"]);
  assert.deepEqual(results.slice(9), ["ok", "site"]);
});

test("R2・R3: 断るときは、日本時間の次の 0 時までの時間を返す", () => {
  const full: Tally = { day: "2026-12-27", total: 10, visitors: {} };
  const { admission } = take(full, "a", noon, limits);
  assert.deepEqual(admission, { ok: false, scope: "site", retryAfterMs: 12 * 3_600_000 });
});

test("R4: 日本時間の 0 時で日が替わり、0 から数え直す", () => {
  const before = Date.parse("2026-12-27T23:59:59.999+09:00");
  const midnight = Date.parse("2026-12-28T00:00:00+09:00");
  assert.equal(jstDay(before), "2026-12-27");
  assert.equal(nextJstMidnight(before), midnight);
  assert.equal(jstDay(midnight), "2026-12-28");
  assert.equal(nextJstMidnight(midnight), midnight + 86_400_000);
  const full: Tally = { day: "2026-12-27", total: 10, visitors: { a: 3 } };
  assert.deepEqual(run(["a"], midnight, full), {
    results: ["ok"],
    tally: { day: "2026-12-28", total: 1, visitors: { a: 1 } },
  });
});

test("R5: 鍵に IP を含めず、同じ日の同じ IP は同じ値、日か秘密の値が違えば別の値にする", async () => {
  const key = await visitorKey("203.0.113.7", "secret", noon);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await visitorKey("203.0.113.7", "secret", noon + 1000), key);
  assert.notEqual(await visitorKey("203.0.113.7", "secret", noon + 86_400_000), key);
  assert.notEqual(await visitorKey("203.0.113.7", "other", noon), key);
  assert.notEqual(await visitorKey("203.0.113.8", "secret", noon), key);
});

test("R6: IPv6 は書き方によらず先頭 64 ビットでまとめ、IPv4 はそのまま使う", () => {
  assert.equal(networkOf("203.0.113.7"), "203.0.113.7");
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2");
  assert.equal(networkOf("2001:0DB8:0001:0002::9"), "2001:db8:1:2");
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0");
  assert.equal(networkOf("::1"), "0:0:0:0");
});
