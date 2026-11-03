"use client";

// 議案を入れて API に採決させ、決議を表示するフォーム（.scratch/api/spec.md の R14〜R17）。
import { type Resolution, UNITS } from "@magi/core";
import { type FormEvent, useState } from "react";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; resolution: Resolution }
  | { kind: "error"; message: string };

const displayName = (id: string): string => UNITS.find((u) => u.id === id)?.displayName ?? id;
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

export function ResolutionForm() {
  const [proposition, setProposition] = useState("");
  const [unanimous, setUnanimous] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });

  async function submit(): Promise<void> {
    setState({ kind: "loading" });
    let res: Response;
    try {
      res = await fetch("/api/resolutions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposition, unanimous }),
      });
    } catch {
      setState({ kind: "error", message: "画面のサーバーに接続できない" });
      return;
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      // 転送先の API に届かない・待ちきれないと、Next.js が JSON でない応答を返す
      setState({
        kind: "error",
        message: `API の応答を読めない（${res.status}）。API のサーバー（pnpm api）が動いていないか、180 秒以内に応答が返らなかった`,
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
    void submit();
  }

  const loading = state.kind === "loading";
  return (
    <section>
      <form onSubmit={onSubmit}>
        <p>
          {/* R17 */}
          議案は Gemini API に送られます。個人情報・機密・固有名・金額・社名は書かないでください。
        </p>
        <textarea
          aria-label="議案"
          placeholder="例: 週 1 回の在宅勤務を週 3 回に増やす"
          value={proposition}
          onChange={(e) => setProposition(e.target.value)}
          rows={3}
          cols={60}
          required
        />
        <div>
          <label>
            <input
              type="checkbox"
              checked={unanimous}
              onChange={(e) => setUnanimous(e.target.checked)}
            />
            全会一致で採決する
          </label>
        </div>
        {/* R15 */}
        <button type="submit" disabled={loading || proposition.trim() === ""}>
          {loading ? "採決中…" : "採決する"}
        </button>
      </form>
      {state.kind === "error" && <p role="alert">{state.message}</p>}
      {state.kind === "done" && <ResolutionView resolution={state.resolution} />}
    </section>
  );
}

/** R14: 決議・各ユニットの採点・判定・理由・付帯条件を出す。 */
function ResolutionView({ resolution }: { resolution: Resolution }) {
  return (
    <article>
      <h2>決議: {resolution.final_decision === "PASSED" ? "可決" : "否決"}</h2>
      <p>採決規則: {resolution.voting_rule === "UNANIMOUS" ? "全会一致" : "過半数"}</p>
      <ul>
        {resolution.units.map((unit) => (
          <li key={unit.id}>
            <strong>
              {displayName(unit.id)}（{unit.id}）
            </strong>{" "}
            採点 {signed(unit.score)} / 閾値 {signed(unit.threshold)}{" "}
            {unit.verdict === "APPROVE" ? "賛成" : "反対"}
            {unit.model !== undefined && `（${unit.model}）`}
            <p>理由: {unit.reasoning}</p>
            {unit.condition !== null && <p>付帯条件: {unit.condition}</p>}
          </li>
        ))}
      </ul>
      {resolution.user_conditions.length > 0 && (
        <>
          <h3>可決の付帯条件（あなたが履行する）</h3>
          <ul>
            {resolution.user_conditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
