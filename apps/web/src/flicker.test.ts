import assert from "node:assert/strict";
import { test } from "node:test";

import {
  brightnessChanges,
  createFlickerPlan,
  FLICKER_RULES as R,
  type FlickerPlan,
  flickerKeyframes,
  maxPerSecond,
  POSITIONS,
} from "./flicker.ts";

/** 種付きの乱数（mulberry32）。同じ種なら同じ並びを返す */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EPS = 1e-9;
const plans: FlickerPlan[] = Array.from({ length: 2000 }, (_, seed) =>
  createFlickerPlan(seeded(seed)),
);

/** 明るい光の光り始めと、そのとき光るパネルの数 */
function brightEvents(plan: FlickerPlan): { start: number; end: number; size: number }[] {
  const byStart = new Map<number, { end: number; size: number }>();
  for (const position of POSITIONS) {
    for (const s of plan.segments[position]) {
      if (s.kind !== "lit") continue;
      const e = byStart.get(s.start) ?? { end: s.end, size: 0 };
      e.size++;
      byStart.set(s.start, e);
    }
  }
  return [...byStart].map(([start, e]) => ({ start, ...e })).sort((a, b) => a.start - b.start);
}

test(`D19: 明るい光は ${R.lit} 秒で、1〜3 枚が同時に光り、光り始めの間隔は ${R.gapMin}〜${R.gapMax} 秒（継ぎ目は ${R.gapMin} 秒以上）`, () => {
  for (const plan of plans) {
    const events = brightEvents(plan);
    for (const e of events) {
      assert.ok(Math.abs(e.end - e.start - R.lit) < EPS);
      assert.ok(e.size >= 1 && e.size <= 3);
    }
    for (let i = 1; i < events.length; i++) {
      const gap = events[i]!.start - events[i - 1]!.start;
      assert.ok(gap >= R.gapMin - EPS && gap <= R.gapMax + EPS, `間隔 ${gap}`);
    }
    const wrap = plan.period - events.at(-1)!.start + events[0]!.start;
    assert.ok(wrap >= R.gapMin - EPS, `継ぎ目 ${wrap}`);
  }
});

test(`D20: ${R.tripleBy} 秒以内に 3 枚同時、${R.varietyBy} 秒以内に 1 枚だけと 2 枚同時の光がある`, () => {
  for (const plan of plans) {
    const events = brightEvents(plan);
    assert.ok(events.some((e) => e.size === 3 && e.end <= R.tripleBy + EPS));
    assert.ok(events.some((e) => e.size === 1 && e.end <= R.varietyBy + EPS));
    assert.ok(events.some((e) => e.size === 2 && e.end <= R.varietyBy + EPS));
  }
});

test(`D21: ほのかなちらつきは ${R.dimOn.toFixed(3)} 秒ずつ ${R.dimBurstMin}〜${R.dimBurstMax} 回続き、そのパネルの明るい光と ${R.dimMargin.toFixed(3)} 秒以上離れる`, () => {
  for (const plan of plans) {
    for (const position of POSITIONS) {
      const dims = plan.segments[position].filter((s) => s.kind === "dim");
      const lits = plan.segments[position].filter((s) => s.kind === "lit");
      for (const d of dims) {
        assert.ok(Math.abs(d.end - d.start - R.dimOn) < EPS);
        for (const l of lits) {
          assert.ok(
            d.end + R.dimMargin <= l.start + EPS || l.end + R.dimMargin <= d.start + EPS,
            "明るい光に近すぎる",
          );
        }
      }
      // 続きの長さ: 間が dimOff ちょうどの区間を 1 続きとみる
      let run = dims.length > 0 ? 1 : 0;
      for (let i = 1; i <= dims.length; i++) {
        if (i < dims.length && Math.abs(dims[i]!.start - dims[i - 1]!.end - R.dimOff) < EPS) {
          run++;
          continue;
        }
        if (run > 0) assert.ok(run >= R.dimBurstMin && run <= R.dimBurstMax, `続き ${run} 回`);
        run = 1;
      }
    }
  }
});

test(`契約: 各パネルの区間は 0〜${R.period} 秒に収まり、重ならない。同じ種なら同じ予定になる`, () => {
  for (const plan of plans) {
    assert.equal(plan.period, R.period);
    for (const position of POSITIONS) {
      const segs = plan.segments[position];
      for (const [i, s] of segs.entries()) {
        assert.ok(s.start >= 0 && s.end <= plan.period + EPS && s.start < s.end);
        if (i > 0) assert.ok(segs[i - 1]!.end <= s.start + EPS, "重なり");
      }
    }
  }
  assert.deepEqual(createFlickerPlan(seeded(7)), createFlickerPlan(seeded(7)));
});

test("D22: 採決の始まり・決議の切り替わり・すぐ次の採決を足しても、どの 1 秒も変化は 6 回まで", () => {
  for (const plan of plans.slice(0, 300)) {
    const ev = brightnessChanges(plan, 2 * plan.period * 1000);
    const within = (from: number, to: number) => ev.filter((e) => e >= from && e < to);
    assert.ok(maxPerSecond(ev) <= 6, "採決中だけ");
    assert.ok(maxPerSecond([0, ...within(0, 2000)]) <= 6, "採決の始まり");
    for (let T = 50; T < plan.period * 1000; T += 37) {
      // 決議が T に出る（離反なら T+1 秒に CASPER-3 が赤へ）
      assert.ok(maxPerSecond([...within(T - 1000, T), T, T + 1000]) <= 6, `決議 ${T}`);
    }
    // 採決の始まり（0）→ T に決議 → d ミリ秒後に次の採決。次の採決は別の予定で動く
    const next = plans[(plans.indexOf(plan) + 1) % plans.length]!;
    const nextEv = brightnessChanges(next, 1000);
    for (let T = 1; T < 1500; T += 23) {
      for (let d = 0; d <= 1500; d += 100) {
        const times = [
          0,
          ...within(0, T),
          T,
          ...(d > 1000 ? [T + 1000] : []),
          T + d,
          ...nextEv.map((e) => T + d + e),
        ];
        assert.ok(maxPerSecond(times) <= 6, `短い採決 ${T}・再採決 ${d}`);
      }
    }
  }
});

test("契約: random が定数を返しても予定を作り終える", () => {
  for (const c of [0, 0.5, 0.999, 1 - 2 ** -53]) {
    const plan = createFlickerPlan(() => c);
    // 1 に限りなく近い定数では、3 番目の光が varietyBy ちょうどに光り終える（D20 の最悪の場合）
    const events = brightEvents(plan);
    assert.ok(
      events.some((e) => e.size === 3 && e.end <= R.tripleBy + EPS),
      `定数 ${c}: 3 枚同時`,
    );
    assert.ok(
      events.some((e) => e.size === 1 && e.end <= R.varietyBy + EPS),
      `定数 ${c}: 1 枚だけ`,
    );
    assert.ok(
      events.some((e) => e.size === 2 && e.end <= R.varietyBy + EPS),
      `定数 ${c}: 2 枚同時`,
    );
  }
});

test("flickerKeyframes: 3 枚ぶんのキーフレームを、時刻の順に 0% から 100% まで出す", () => {
  const css = flickerKeyframes(plans[0]!, "magi-flicker-1");
  for (const position of POSITIONS) {
    const block = css
      .split("\n")
      .find((l) => l.startsWith(`@keyframes magi-flicker-1-${position} `));
    assert.ok(block !== undefined, position);
    const pcts = [...block.matchAll(/([\d.]+)% \{/g)].map((m) => Number(m[1]));
    assert.equal(pcts[0], 0);
    assert.equal(pcts.at(-1), 100);
    for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i]! >= pcts[i - 1]!, `${position} の順番`);
  }
});
