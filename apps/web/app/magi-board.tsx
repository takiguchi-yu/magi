// 審議の表示（.scratch/web-design/spec.md の D1〜D7）。状態を持たず、決議と状態だけから見た目を決める。
import { type JudgedUnit, type Resolution, type UnitId, UNITS } from "@magi/core";

import styles from "./magi-board.module.css";

export type BoardState = "idle" | "loading" | "done";

interface Props {
  state: BoardState;
  resolution?: Resolution | undefined;
}

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
const unitOf = (id: UnitId) => UNITS.find((u) => u.id === id)!;

/** D1: 劇中と同じ並び。上・左下・右下。 */
const LAYOUT: { id: UnitId; position: "top" | "left" | "right" }[] = [
  { id: "GUARDIAN", position: "top" },
  { id: "VISIONARY", position: "left" },
  { id: "LOGIC", position: "right" },
];

function motion(state: BoardState, resolution: Resolution | undefined): string {
  if (state === "loading") return "DELIBERATING 審議中";
  if (state === "done" && resolution !== undefined) {
    return resolution.final_decision === "PASSED" ? "PASSED 可決" : "REJECTED 否決";
  }
  return "STANDBY 待機";
}

function Panel({
  id,
  position,
  state,
  judged,
}: {
  id: UnitId;
  position: "top" | "left" | "right";
  state: BoardState;
  judged: JudgedUnit | undefined;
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
  return (
    <div className={`${styles.panel} ${styles[position]} ${tone}`} role="img" aria-label={label}>
      {position === "top" && <span className={styles.name}>{unit.displayName}</span>}
      <span className={styles.verdict}>{verdict}</span>
      {position !== "top" && <span className={styles.name}>{unit.displayName}</span>}
    </div>
  );
}

export function MagiBoard({ state, resolution }: Props) {
  const judgedOf = (id: UnitId) =>
    state === "done" ? resolution?.units.find((u) => u.id === id) : undefined;
  const rule = resolution?.voting_rule ?? "—";
  const models = [...new Set(resolution?.units.flatMap((u) => (u.model ? [u.model] : [])) ?? [])];

  return (
    <section className={styles.board} aria-label="MAGI の審議">
      <div className={styles.link}>
        <span>DIRECT LINK CONNECTION: MAGI_API</span>
        <span>ACCESS MODE: LOCAL</span>
      </div>

      <h2 className={styles.title}>
        <span className={styles.bars} aria-hidden="true" />
        <span className={styles.titleText}>
          <span>RESULT OF THE DELIBERATION</span>
          <span className={styles.motion} aria-live="polite">
            MOTION: {motion(state, resolution)}
          </span>
        </span>
      </h2>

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
            {resolution !== undefined && state === "done"
              ? `${resolution.units.filter((u) => u.verdict === "APPROVE").length} / 3`
              : "—"}
          </dd>
        </dl>

        <div className={styles.triad}>
          {/* 連結の帯。座標は magi-board.module.css の図の座標（幅 100 × 高さ 90）と同じ */}
          <svg className={styles.links} viewBox="0 0 100 90" aria-hidden="true">
            <line x1="37" y1="37" x2="25" y2="49" />
            <line x1="63" y1="37" x2="75" y2="49" />
            <line x1="40" y1="77" x2="60" y2="77" />
          </svg>
          {LAYOUT.map(({ id, position }) => (
            <Panel key={id} id={id} position={position} state={state} judged={judgedOf(id)} />
          ))}
          <div className={styles.core} aria-hidden="true">
            MAGI
          </div>
        </div>

        <dl className={styles.info}>
          {LAYOUT.map(({ id }) => {
            const judged = judgedOf(id);
            return (
              <div key={id} className={styles.infoGroup}>
                <dt>{unitOf(id).displayName}</dt>
                <dd>
                  SCORE: {judged === undefined ? "—" : signed(judged.score)}
                  <br />
                  THRESHOLD: {judged === undefined ? "—" : signed(judged.threshold)}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}
