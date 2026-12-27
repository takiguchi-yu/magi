// 審議の表示（.scratch/web-design/spec.md の D1〜D22）。状態を持たず、決議と状態と点滅の予定だけから見た目を決める。
// 離反の演出（D10〜D15）の時間差は、CSS のアニメーションの遅延で付ける（magi-board.module.css の --hold・--shake）。
// 採決中の点滅（D4・D18）は、フォームが採決ごとに作った予定からキーフレームを作り、パネルの --flicker-name で指す。
import { type JudgedUnit, type Resolution, soleDissenter, type UnitId, UNITS } from "@magi/core";
import type { CSSProperties, ReactNode, Ref } from "react";

import { type FlickerPlan, flickerKeyframes } from "../src/flicker.ts";

import styles from "./magi-board.module.css";

export type BoardState = "idle" | "loading" | "done";

interface Props {
  state: BoardState;
  resolution?: Resolution | undefined;
  /** 採決中の点滅の予定と、キーフレームの名前の頭（採決ごとに変える）。採決中だけ渡す */
  flicker?: { plan: FlickerPlan; name: string } | undefined;
  /** 採決中に見せる範囲の上端（見出し）と下端（3 枚のパネル）。フォームが自動スクロールに使う（D23） */
  titleRef?: Ref<HTMLHeadingElement> | undefined;
  triadRef?: Ref<HTMLDivElement> | undefined;
}

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
const unitOf = (id: UnitId) => UNITS.find((u) => u.id === id)!;

/** D1: 劇中と同じ並び。上・左下・右下。 */
const LAYOUT: { id: UnitId; position: "top" | "left" | "right" }[] = [
  { id: "GUARDIAN", position: "top" },
  { id: "VISIONARY", position: "left" },
  { id: "LOGIC", position: "right" },
];

/** 離反の演出を出すユニット。劇中で 1 台だけ自爆を拒んだ CASPER-3 に当たる。 */
const DEFECTOR: UnitId = "VISIONARY";

/** 書き出した画面は公開サイト、開発サーバーは手元だけで使う。 */
const ACCESS_MODE = process.env.NODE_ENV === "production" ? "PUBLIC" : "LOCAL";

const LOADING_MOTION = "DELIBERATING 審議中";

/** D14: 読み上げ用の状態表示に入れる文。決議が出た時点で入れる（見た目の時間差は待たない）。 */
function announcement(state: BoardState, resolution: Resolution | undefined, defection: boolean) {
  if (state === "loading") return "審議中";
  if (state !== "done" || resolution === undefined) return "";
  const decision = resolution.final_decision === "PASSED" ? "可決" : "否決";
  return defection ? `決議: ${decision}。CASPER-3 だけが反対` : `決議: ${decision}`;
}

function motion(state: BoardState, resolution: Resolution | undefined): string {
  if (state === "loading") return LOADING_MOTION;
  if (state === "done" && resolution !== undefined) {
    return resolution.final_decision === "PASSED" ? "PASSED 可決" : "REJECTED 否決";
  }
  return "STANDBY 待機";
}

/**
 * D12: hold のときは、--hold の間 pending を見せてから children に切り替える。
 * 2 つを同じ升目に重ねるので、切り替わっても幅が変わらない。
 */
function Held({
  hold,
  pending,
  children,
}: {
  hold: boolean;
  pending: ReactNode;
  children: ReactNode;
}) {
  if (!hold) return <>{children}</>;
  return (
    <span className={styles.held}>
      <span className={styles.heldPending} aria-hidden="true">
        {pending}
      </span>
      <span className={styles.heldFinal}>{children}</span>
    </span>
  );
}

function Panel({
  id,
  position,
  state,
  judged,
  defected,
  flicker,
}: {
  id: UnitId;
  position: "top" | "left" | "right";
  state: BoardState;
  judged: JudgedUnit | undefined;
  /** D11: このパネルが離反の演出で遅れて切り替わるか */
  defected: boolean;
  flicker: Props["flicker"];
}) {
  const unit = unitOf(id);
  const verdict =
    state === "loading"
      ? "審議中"
      : judged === undefined
        ? "待機"
        : judged.verdict === "APPROVE"
          ? "承認"
          : "否定";
  const tone =
    state === "loading"
      ? styles.loading
      : judged === undefined
        ? styles.idle
        : judged.verdict === "APPROVE"
          ? styles.approve
          : styles.deny;
  const label = `${unit.displayName}: ${verdict}${judged === undefined ? "" : `（採点 ${signed(judged.score)}）`}`;
  // D4: 採決中は、予定から作ったこのパネルのキーフレームを .loading の animation に指させる
  const flickerStyle =
    state === "loading" && flicker !== undefined
      ? ({
          "--flicker-name": `${flicker.name}-${position}`,
          "--flicker-period": `${flicker.plan.period}s`,
        } as CSSProperties)
      : undefined;
  return (
    <div
      className={`${styles.panel} ${styles[position]} ${tone} ${defected ? styles.defected : ""}`}
      style={flickerStyle}
      role="img"
      aria-label={label}
    >
      {position === "top" && <span className={styles.name}>{unit.displayName}</span>}
      <span className={styles.verdict}>
        <Held hold={defected} pending={<span className={styles.pendingVerdict}>審議中</span>}>
          {verdict}
        </Held>
      </span>
      {position !== "top" && <span className={styles.name}>{unit.displayName}</span>}
    </div>
  );
}

export function MagiBoard({ state, resolution, flicker, titleRef, triadRef }: Props) {
  const judgedOf = (id: UnitId) =>
    state === "done" ? resolution?.units.find((u) => u.id === id) : undefined;
  const rule = resolution?.voting_rule ?? "—";
  const models = [...new Set(resolution?.units.flatMap((u) => (u.model ? [u.model] : [])) ?? [])];
  // D10: 採決規則によらず、反対が CASPER-3 だけの決議で演出を出す
  const defection =
    state === "done" && resolution !== undefined && soleDissenter(resolution) === DEFECTOR;

  return (
    <section className={styles.board} aria-label="MAGI の審議">
      {/* D18: 採決ごとの点滅の予定から作ったキーフレーム。中身は数値から作るだけで、入力の文字は入らない */}
      {state === "loading" && flicker !== undefined && (
        <style>{flickerKeyframes(flicker.plan, flicker.name)}</style>
      )}
      <div className={styles.link}>
        <span>DIRECT LINK CONNECTION: MAGI_API</span>
        <span>ACCESS MODE: {ACCESS_MODE}</span>
      </div>

      <h2 ref={titleRef} className={styles.title}>
        <span className={styles.bars} aria-hidden="true" />
        <span className={styles.titleText}>
          <span>RESULT OF THE DELIBERATION</span>
          <span className={styles.motion}>
            MOTION:{" "}
            <Held hold={defection} pending={LOADING_MOTION}>
              {motion(state, resolution)}
            </Held>
          </span>
        </span>
      </h2>

      {/* D13: 警告文の行はいつも確保し、出たときに画面がずれないようにする。見た目だけの文なので読み上げない */}
      <div className={styles.warningSlot} aria-hidden="true">
        {defection && <span className={styles.warning}>WARNING: CASPER-3 DEFECTED</span>}
      </div>
      {/* D14: 読み上げ用の状態表示はいつも置き、中身の文だけを替える（後から足した要素は読まれないことがある） */}
      <p className={styles.srOnly} role="status">
        {announcement(state, resolution, defection)}
      </p>

      <div className={styles.stage}>
        <dl className={styles.info}>
          <dt>RULE:</dt>
          <dd>{rule}</dd>
          <dt>UNITS:</dt>
          <dd>3</dd>
          <dt>MODEL:</dt>
          <dd>{models.length > 0 ? models.join(" / ") : "—"}</dd>
          <dt>APPROVALS:</dt>
          <dd>
            <Held hold={defection} pending="—">
              {resolution !== undefined && state === "done"
                ? `${resolution.units.filter((u) => u.verdict === "APPROVE").length} / 3`
                : "—"}
            </Held>
          </dd>
        </dl>

        <div ref={triadRef} className={styles.triad}>
          {/* 連結の帯。座標は magi-board.module.css の図の座標（幅 100 × 高さ 90）と同じ */}
          <svg className={styles.links} viewBox="0 0 100 90" aria-hidden="true">
            <line x1="37" y1="37" x2="25" y2="49" />
            <line x1="63" y1="37" x2="75" y2="49" />
            <line x1="40" y1="77" x2="60" y2="77" />
          </svg>
          {LAYOUT.map(({ id, position }) => (
            <Panel
              key={id}
              id={id}
              position={position}
              state={state}
              judged={judgedOf(id)}
              defected={defection && id === DEFECTOR}
              flicker={flicker}
            />
          ))}
          <div className={styles.core} aria-hidden="true">
            MAGI
          </div>
        </div>

        <dl className={styles.info}>
          {LAYOUT.map(({ id }) => {
            const judged = judgedOf(id);
            const hold = defection && id === DEFECTOR;
            return (
              <div key={id} className={styles.infoGroup}>
                <dt>{unitOf(id).displayName}</dt>
                <dd>
                  SCORE:{" "}
                  <Held hold={hold} pending="—">
                    {judged === undefined ? "—" : signed(judged.score)}
                  </Held>
                  <br />
                  THRESHOLD:{" "}
                  <Held hold={hold} pending="—">
                    {judged === undefined ? "—" : signed(judged.threshold)}
                  </Held>
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}
