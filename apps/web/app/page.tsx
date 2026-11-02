// 雛形の画面。@magi/core のユニットの定義を読み込んで表示するだけで、Gemini は呼ばない。
import { UNITS } from "@magi/core";

export default function Home() {
  return (
    <main>
      <h1>MAGI</h1>
      <ul>
        {UNITS.map((unit) => (
          <li key={unit.id}>
            <h2>
              {unit.displayName}（{unit.id}）
            </h2>
            <p>{unit.concerns.join("、")}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
