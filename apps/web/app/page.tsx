// 画面。議案を入れて API（apps/api）に採決させ、MAGI の審議画面として結果を表示する。
import { UNITS } from "@magi/core";

import { About } from "./about.tsx";
import { ResolutionForm } from "./resolution-form.tsx";

import styles from "./page.module.css";

export default function Home() {
  return (
    <main>
      <h1 className={styles.srOnly}>MAGI</h1>
      <ResolutionForm />
      <section className={styles.roster}>
        <h2 className={styles.rosterTitle}>3 つのユニット</h2>
        <ul className={styles.rosterList}>
          {UNITS.map((unit) => (
            <li key={unit.id}>
              <strong>
                {unit.displayName}（{unit.id}）
              </strong>
              <span>{unit.concerns.join("、")}</span>
            </li>
          ))}
        </ul>
      </section>
      <About />
    </main>
  );
}
