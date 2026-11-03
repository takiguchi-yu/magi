// 画面。議案を入れて API（apps/api）に採決させ、結果を表示する。見た目は画面の設計のときに作り込む。
import { UNITS } from "@magi/core";

import { ResolutionForm } from "./resolution-form.tsx";

export default function Home() {
  return (
    <main>
      <h1>MAGI</h1>
      <ResolutionForm />
      <h2>3 つのユニット</h2>
      <ul>
        {UNITS.map((unit) => (
          <li key={unit.id}>
            {unit.displayName}（{unit.id}）: {unit.concerns.join("、")}
          </li>
        ))}
      </ul>
    </main>
  );
}
