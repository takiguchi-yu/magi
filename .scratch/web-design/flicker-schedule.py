"""採決中の点滅の予定表。CSS のキーフレームと、閃光の数の計算を同じ表から作る。

下の予定は 8 秒を 1 周期として書き、SCALE 倍に伸ばして使う。キーフレームは周期に対する割合なので、
テンポを決めるのは CSS の animation の秒数（P）のほう。テンポを変えるときは、SCALE を変えて閃光の数を計算し直し、
--css が出す animation の 3 行（とキーフレーム）を magi-board.module.css に貼る。この計算を流すと、CSS の秒数が P と同じかも確かめる。
"""
SCALE = 2.5  # テンポ。大きいほどゆったりする（2026-11-03 に「忙しなさすぎる」で 1.0 → 1.5、「もっとゆっくりで良い」で 1.5 → 2.5）

# 明るい光（オレンジ）。同時に光るパネルは 1 回の光として数える。(始まり, 光るパネル)
_BRIGHT = [
    (0.30, "left"), (0.85, "top right"), (1.60, "right"), (2.20, "top"), (2.75, "left top right"),
    (3.50, "left"), (4.05, "right left"), (4.80, "top"), (5.40, "right"), (5.95, "top left"),
    (6.70, "right"), (7.30, "top"),
]
# ほのかなちらつき（閃光に当たらない明るさ）。(始まり, 回数)
_DIM = {
    "top": [(1.20, 3), (3.30, 2), (5.20, 3), (6.30, 4)],
    "left": [(0.60, 2), (1.80, 3), (4.40, 3), (6.60, 4), (7.60, 2)],
    "right": [(0.35, 3), (2.05, 3), (3.20, 3), (4.60, 3), (5.90, 3), (7.20, 3)],
}

P = 8.0 * SCALE  # 3 枚共通の 1 周期（秒）
LIT = 0.15 * SCALE  # 明るい光の長さ
DIM_ON, DIM_OFF = 0.06 * SCALE, 0.06 * SCALE  # ほのかなちらつき 1 回の長さと間
BRIGHT = [(s * SCALE, who) for s, who in _BRIGHT]
DIM = {panel: [(s * SCALE, n) for s, n in bursts] for panel, bursts in _DIM.items()}
PANELS = ["top", "left", "right"]


def segments(panel):
    """パネルの (始まり, 終わり, 状態) の一覧。状態は lit か dim。"""
    segs = [(s, s + LIT, "lit") for s, who in BRIGHT if panel in who.split()]
    for s, n in DIM[panel]:
        segs += [(s + k * (DIM_ON + DIM_OFF), s + k * (DIM_ON + DIM_OFF) + DIM_ON, "dim") for k in range(n)]
    segs.sort()
    for a, b in zip(segs, segs[1:]):
        assert a[1] <= b[0] + 1e-9, f"{panel}: 重なり {a} {b}"
    assert segs[-1][1] <= P, panel
    return segs


# ---- 閃光の数の計算（WCAG 2.3.1）と、CSS のキーフレームの出力 ----
# 使い方:
#   python3 .scratch/web-design/flicker-schedule.py          閃光の数を計算する
#   python3 .scratch/web-design/flicker-schedule.py --css    キーフレームを出す（magi-board.module.css の think-* に貼る）
import bisect
import sys

# 相対輝度。暗い色・ほのかなちらつき・明るい光、決議の色
LUM = {"dark": 0.0216, "dim": 0.1085, "lit": 0.4253}
STYLE = {
    "dark": "    background: var(--idle);\n    color: var(--orange);\n",
    "dim": "    background: var(--flicker);\n    color: var(--flicker-text);\n",
    "lit": "    background: var(--orange);\n    color: var(--ink);\n",
}


def keyframes(panel):
    points = {0.0: "dark", P: "dark"}
    for s, e, st in segments(panel):
        points[round(s, 3)] = st
        points.setdefault(round(e, 3), "dark")
    out = [f"@keyframes think-{panel} {{"]
    for t in sorted(points):
        pct = f"{t / P * 100:.3f}".rstrip("0").rstrip(".")  # Oxfmt と同じく末尾の 0 を省く
        out.append(f"  {pct}% {{\n{STYLE[points[t]]}  }}")
    out.append("}")
    return "\n".join(out) + "\n"


def change_times(horizon_ms=180_000):
    """相対輝度の差 0.1 以上の変化が起きる時刻（ミリ秒）。同じ瞬間に変わるパネルは 1 回にまとめる。"""
    ms = int(P * 1000)
    state = {p: ["dark"] * ms for p in PANELS}
    for p in PANELS:
        for s, e, st in segments(p):
            for t in range(round(s * 1000), round(e * 1000)):
                state[p][t] = st
    out, prev = [], [LUM[state[p][0]] for p in PANELS]
    for t in range(1, horizon_ms):
        cur = [LUM[state[p][t % ms]] for p in PANELS]
        if any(abs(c - q) >= 0.1 for c, q in zip(cur, prev)):
            out.append(t)
        prev = cur
    return out


def change_times_per_panel(horizon_ms=180_000):
    """パネルごとに別に数えた変化の時刻（同じ瞬間に 2 枚変わったら 2 回）。視野でまとめる数え方との比較用。"""
    ms = int(P * 1000)
    out = []
    for p in PANELS:
        state = ["dark"] * ms
        for s, e, st in segments(p):
            for t in range(round(s * 1000), round(e * 1000)):
                state[t] = st
        prev = LUM[state[0]]
        for t in range(1, horizon_ms):
            cur = LUM[state[t % ms]]
            if abs(cur - prev) >= 0.1:
                out.append(t)
            prev = cur
    return out


def max_in_one_second(times):
    times = sorted(times)
    return max((bisect.bisect_left(times, s + 1000) - i for i, s in enumerate(times)), default=0)


if __name__ == "__main__":
    if "--css" in sys.argv:
        for p in PANELS:
            print(f".{p}.loading {{\n  animation: think-{p} {P:g}s steps(1, end) infinite;\n}}\n")
        print("\n".join(keyframes(p) for p in PANELS))
        sys.exit()
    # CSS の animation の秒数が P と同じか（キーフレームは割合なので、秒数がずれるとテンポと閃光の数がこの計算と食い違う）
    import pathlib
    import re
    css = (pathlib.Path(__file__).resolve().parents[2] / "apps/web/app/magi-board.module.css").read_text()
    secs = {m[0]: float(m[1]) for m in re.findall(r"animation: think-(top|left|right) ([0-9.]+)s", css)}
    assert secs == {p: P for p in PANELS}, f"CSS の秒数 {secs} が P={P} と違う。--css の animation の 3 行を貼り直す"
    print(f"CSS の animation の秒数は P と同じ（{P:g} 秒）")
    ev = change_times()
    print("採決中だけ: 1 秒の窓の最大", max_in_one_second(ev), "回")
    # 入口: 採決の始まり（t=0）に決議の色から暗い色へ 1 回
    print("採決の始まりを足すと:", max_in_one_second([0] + [e for e in ev if e < 2000]), "回")
    # 出口: 決議が T に出て 1 回、離反なら T+1 秒に CASPER-3 が赤へ 1 回
    worst = max(max_in_one_second([e for e in ev if T - 1000 < e < T] + [T, T + 1000]) for T in range(10, 178_000, 7))
    print("決議が出たときの切り替わり（離反を含む）を足すと:", worst, "回")
    short = max(max_in_one_second([0] + [e for e in ev if e < T] + [T, T + 1000]) for T in range(1, 1500, 3))
    print("1.5 秒以内に決議が返る採決:", short, "回")
    # 決議が T に出て、d ミリ秒後に次の採決を始める（S5 の経路）。決議の切り替わり 1 回と、次の採決の始まり 1 回を足す
    # 離反なら T+1 秒に CASPER-3 が赤へ変わるが、それより先に次の採決を始めたら起きない
    cycle = int(P * 1000)
    revote = max(
        max_in_one_second(
            [e for e in ev if T - 1000 < e < T] + [T] + ([T + 1000] if d > 1000 else []) + [T + d] + [T + d + e for e in ev if e < 1000]
        )
        for T in range(cycle, 2 * cycle, 5)
        for d in range(50, 1501, 50)
    )
    print("決議のあと 1.5 秒以内にもう一度採決する:", revote, "回")
    # 採決の始まり（0）→ T に決議 → d ミリ秒後に次の採決、が 1 秒の中に重なる場合（短い採決のすぐあとの再採決）
    both = {}
    for T in range(1, 1500):
        for d in range(0, 400, 2):
            ev2 = [0] + [e for e in ev if e < T] + [T] + ([T + 1000] if d > 1000 else []) + [T + d] + [T + d + e for e in ev if e < 1000]
            n = max_in_one_second(ev2)
            if n > 6:
                both.setdefault("T", []).append(T)
                both.setdefault("d", []).append(d)
    if both:
        print(f"1.5 秒以内に決議が返り、すぐ次の採決を始める: 上限を超えるのは T={min(both['T'])}〜{max(both['T'])} ms、d≤{max(both['d'])} ms のときだけ")
    else:
        print("1.5 秒以内に決議が返り、すぐ次の採決を始める: 上限を超えない")
    print("参考: 採決中だけ、同じ瞬間の変化もパネルごとに別に数えると", max_in_one_second(change_times_per_panel()), "回")
    first_all = min((s for s, who in BRIGHT if len(who.split()) == 3), default=None)
    print("参考: 3 枚同時の明るい光が最初に出るのは、採決の開始から", first_all, "秒")
    print("上限は 6 回（閃光 3 回）")
