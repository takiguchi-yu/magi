"use client";

// 議案を入れて API に採決させ、決議を表示するフォーム（.scratch/api/spec.md の R14〜R17）。
// 審議の見た目は MagiBoard（.scratch/web-design/spec.md）に任せ、ここは入力・送信・状態の遷移を持つ。
import { MAX_PROPOSITION_LENGTH, type Resolution, UNITS } from "@magi/core";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { createFlickerPlan, type FlickerPlan } from "../src/flicker.ts";
import { reveal } from "../src/reveal.ts";
import { type BoardState, MagiBoard } from "./magi-board.tsx";

import styles from "./resolution-form.module.css";

type State =
  | { kind: "idle" }
  | { kind: "loading"; flicker: { plan: FlickerPlan; name: string } }
  | { kind: "done"; resolution: Resolution }
  | { kind: "error"; message: string };

const displayName = (id: string): string => UNITS.find((u) => u.id === id)?.displayName ?? id;
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

function boardState(state: State): BoardState {
  if (state.kind === "loading") return "loading";
  if (state.kind === "done") return "done";
  return "idle";
}

export function ResolutionForm() {
  const [proposition, setProposition] = useState("");
  const [unanimous, setUnanimous] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  // 採決ごとに点滅の予定を作り直す（D18）。キーフレームの名前が前の採決と重ならないよう、採決の数を数える
  const votes = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const triadRef = useRef<HTMLDivElement>(null);
  const propositionRef = useRef<HTMLTextAreaElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);

  // D23〜D28: 採決を始めたら審議の表示を、失敗したらエラーを見せる。決議が出たときは動かさない（待つ間に動かした画面を引き戻さない）。
  // 前の決議やエラーが消えて高さが変わったあとの位置で測るので、押した時点ではなく描き終えてから動かす
  useEffect(() => {
    if (state.kind === "loading" && titleRef.current !== null && triadRef.current !== null) {
      reveal(titleRef.current, triadRef.current, "start");
    }
    if (state.kind === "error" && alertRef.current !== null) {
      reveal(alertRef.current, alertRef.current, "end");
    }
  }, [state]);

  async function submit(): Promise<void> {
    votes.current += 1;
    setState({
      kind: "loading",
      flicker: { plan: createFlickerPlan(Math.random), name: `magi-flicker-${votes.current}` },
    });
    let res: Response;
    try {
      res = await fetch("/api/resolutions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposition, unanimous }),
      });
    } catch {
      setState({
        kind: "error",
        message: "サーバーに接続できませんでした。通信の状態を確かめてから、もう一度送ってください",
      });
      return;
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      // API に届かない・待ちきれないと、手前のサーバーが JSON でない応答を返す（手元では、pnpm api が動いていないとき）
      setState({
        kind: "error",
        message: `サーバーの応答を読めませんでした（${res.status}）。少し待ってから送り直してください`,
      });
      return;
    }
    if (!res.ok) {
      // R16: API のエラー（RFC 9457）の detail を出す
      const detail = (json as { detail?: unknown }).detail;
      setState({
        kind: "error",
        message: typeof detail === "string" ? detail : `エラー（${res.status}）`,
      });
      return;
    }
    setState({ kind: "done", resolution: json as Resolution });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // D23: スマホのキーボードを閉じる。開いたままだと審議の表示に被さる
    propositionRef.current?.blur();
    void submit();
  }

  const loading = state.kind === "loading";
  return (
    <>
      <MagiBoard
        state={boardState(state)}
        resolution={state.kind === "done" ? state.resolution : undefined}
        flicker={state.kind === "loading" ? state.flicker : undefined}
        titleRef={titleRef}
        triadRef={triadRef}
      />

      <form className={styles.console} onSubmit={onSubmit}>
        <label className={styles.label} htmlFor="proposition">
          PROPOSITION 議案
        </label>
        <p className={styles.notice}>
          {/* R17 */}
          議案は Google の Gemini API
          に送られます。個人情報・機密・固有名・金額・社名は書かないでください。
        </p>
        <textarea
          ref={propositionRef}
          id="proposition"
          className={styles.textarea}
          placeholder="例: 週 1 回の在宅勤務を週 3 回に増やす"
          value={proposition}
          onChange={(e) => setProposition(e.target.value)}
          rows={3}
          maxLength={MAX_PROPOSITION_LENGTH}
          required
        />
        <div className={styles.row}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={unanimous}
              onChange={(e) => setUnanimous(e.target.checked)}
            />
            全会一致で採決する
          </label>
          {/* R15 */}
          <button
            type="submit"
            className={styles.button}
            disabled={loading || proposition.trim() === ""}
          >
            {loading ? "採決中…" : "採決する"}
          </button>
        </div>
      </form>

      {state.kind === "error" && (
        <p ref={alertRef} className={styles.alert} role="alert">
          {state.message}
        </p>
      )}
      {state.kind === "done" && <ResolutionView resolution={state.resolution} />}
    </>
  );
}

/** R14: 決議・各ユニットの採点・判定・理由・付帯条件を出す。 */
function ResolutionView({ resolution }: { resolution: Resolution }) {
  const passed = resolution.final_decision === "PASSED";
  return (
    <article className={styles.report}>
      <h2 className={`${styles.decision} ${passed ? styles.passed : styles.rejected}`}>
        決議: {passed ? "可決" : "否決"}
      </h2>
      <p className={styles.meta}>
        採決規則: {resolution.voting_rule === "UNANIMOUS" ? "全会一致" : "過半数"}
      </p>
      <ul className={styles.units}>
        {resolution.units.map((unit) => (
          <li
            key={unit.id}
            className={`${styles.unit} ${unit.verdict === "APPROVE" ? styles.approve : styles.deny}`}
          >
            <p className={styles.unitHead}>
              <strong>
                {displayName(unit.id)}（{unit.id}）
              </strong>
              <span>
                採点 {signed(unit.score)} / 閾値 {signed(unit.threshold)}{" "}
                {unit.verdict === "APPROVE" ? "賛成" : "反対"}
                {unit.model !== undefined && `（${unit.model}）`}
              </span>
            </p>
            <p>理由: {unit.reasoning}</p>
            {unit.condition !== null && <p>付帯条件: {unit.condition}</p>}
          </li>
        ))}
      </ul>
      {resolution.user_conditions.length > 0 && (
        <>
          <h3 className={styles.conditionsTitle}>可決の付帯条件（あなたが履行する）</h3>
          <ul className={styles.conditions}>
            {resolution.user_conditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
