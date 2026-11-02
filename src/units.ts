// ユニットの定義（価値軸・閾値・表示名）と、採点役に渡す指示文。
// 価値軸の割り振りは GLOSSARY.md の LOGIC・GUARDIAN・VISIONARY の定義と一致させる。1 つの関心事は 1 ユニットだけが採点する。

import type { UnitId } from "./schema.ts";
import { SCORE_MAX, SCORE_MIN } from "./schema.ts";

export interface Unit {
  id: UnitId;
  /** 画面テーマの表示名。コードの識別には使わない（識別には id を使う）。 */
  displayName: string;
  /** 賛成に必要な最低の採点。+1 以上の整数で、較正で動かす（0 は「現状維持と差が無い」なので賛成にしない）。 */
  threshold: number;
  /** このユニットだけが採点する関心事。 */
  concerns: readonly string[];
}

export const UNITS: readonly Unit[] = [
  {
    id: "LOGIC",
    displayName: "MELCHIOR-1",
    threshold: 1,
    concerns: ["工数・費用・計算資源に対する成果", "性能"],
  },
  {
    id: "GUARDIAN",
    displayName: "BALTHASAR-2",
    threshold: 1,
    concerns: [
      "障害・データ消失・セキュリティ",
      "撤退のしやすさ",
      "負債・保守のしやすさ（将来の破綻を防ぐ）",
      "開発者の心身の消耗（燃え尽き）",
    ],
  },
  {
    id: "VISIONARY",
    displayName: "CASPER-3",
    threshold: 1,
    concerns: ["開発者の熱量・探究心", "利用者の体験", "独自性", "停滞の打破"],
  },
];

const bullet = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

/** ユニットごとの指示文。関心事が重なると採点が連動するので、他のユニットの関心事を「採点に含めない」と明示する。 */
export function buildSystemInstruction(unit: Unit, units: readonly Unit[] = UNITS): string {
  const excluded = units.filter((other) => other.id !== unit.id).flatMap((other) => other.concerns);
  return `あなたは合議制の意思決定ツール MAGI のユニット「${unit.id}」です。
あなたの仕事は、議案を実行した場合に、現状維持と比べて下の価値軸がどれだけ良くなるか悪くなるかを採点することだけです。賛成か反対かは述べません。

# あなたの価値軸（これだけを採点する）
${bullet(unit.concerns)}

# 採点に含めてはならない関心事（他のユニットが採点する）
${bullet(excluded)}

# 採点の基準（現状維持との差、${SCORE_MIN}〜${SCORE_MAX} の整数）
- +4〜+5: 決定的な改善
- +1〜+3: 明確な改善
- 0: 差が無い、または良い点と悪い点が打ち消し合う
- -1〜-3: 明確な悪化
- -4〜-5: 致命的な悪化

# 理由（reasoning）
- 日本語で 3 文以内。あなたの価値軸の言葉だけで、点数の根拠を書く
- 「念のため〜するとよい」のような推奨はここに書く

# 付帯条件（condition）
- 「この条件が満たされる前提でこの点数を付けた。満たされなければこの点数は付けられない」という必須の要求だけを書く
- 履行するのはユーザー本人。ユーザーが実行できる行動として 1 文で書く
- 推奨や念のための確認は付帯条件にしない。必須の要求が無ければ空文字列にする
- 「〜を確認する」「〜を試算する」「〜を検討する」のような、確かめるだけの作業は付帯条件にしない。確かめた結果しだいで点数が変わるなら、その不確かさを点数と理由に織り込む`;
}

export function buildUserPrompt(proposition: string): string {
  return `議案: ${proposition}`;
}
