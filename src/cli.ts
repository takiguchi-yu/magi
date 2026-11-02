#!/usr/bin/env node
// Phase 1 の CLI。`magi <議案>` で 3 ユニットに採決させ、決議を表示する。

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { convene, type Scorer } from "./council.ts";
import { loadDotEnv } from "./env.ts";
import { createGeminiScorer, geminiGenerate } from "./llm/gemini.ts";
import type { JudgedUnit, Resolution } from "./schema.ts";
import { UNITS } from "./units.ts";

export const USAGE = `使い方: magi [--json] [--unanimous] <議案>

  <議案>        現状を変えて 1 つの行動を実行するか否かを問う 1 文
  --json        決議を JSON だけで出す
  --unanimous   全会一致で採決する（既定は過半数）`;

export const PRIVACY_NOTICE = `【注意】MAGI は議案を Gemini API に送ります。無料枠では、送った議案が Google の製品改善に使われ、人が読むこともあります。
議案には個人情報・機密・固有名・金額・社名を書かないでください（この注意は初回だけ表示します）。`;

/** 初回の注意を表示した印のファイル名。 */
export const NOTICE_MARKER = "notice-shown";

export interface CliDeps {
  env: Record<string, string | undefined>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  createScorer: (apiKey: string) => Scorer;
  /** 初回の注意を表示した印を置くディレクトリ。 */
  configDir: string;
  color: boolean;
}

export async function run(argv: readonly string[], deps: CliDeps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        json: { type: "boolean", default: false },
        unanimous: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    deps.stderr(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (parsed.values.help) {
    deps.stdout(USAGE);
    return 0;
  }
  const proposition = parsed.positionals.join(" ").trim();
  if (proposition === "") {
    deps.stderr(USAGE); // R15
    return 2;
  }

  if (showNoticeOnce(deps)) {
    // R17: 初回は注意を読んで議案を見直せるよう、議案を送らずに終える
    deps.stderr("議案は送っていません。注意を確認したうえで、もう一度実行してください。");
    return 1;
  }

  const apiKey = deps.env["GEMINI_API_KEY"];
  if (apiKey === undefined || apiKey === "") {
    // R16
    deps.stderr(
      "環境変数 GEMINI_API_KEY がありません。Google AI Studio で API キーを発行し、リポジトリ直下の .env か環境変数に設定してください。\n" +
        "シェルに空の GEMINI_API_KEY があると .env より優先されます（unset GEMINI_API_KEY で外せます）。",
    );
    return 1;
  }

  const rule = parsed.values.unanimous ? "UNANIMOUS" : "MAJORITY"; // R14
  let resolution: Resolution;
  try {
    resolution = await convene(proposition, rule, UNITS, deps.createScorer(apiKey));
  } catch (error) {
    deps.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }

  // R13・R12
  deps.stdout(
    parsed.values.json
      ? JSON.stringify(resolution, null, 2)
      : formatResolution(resolution, deps.color),
  );
  return 0;
}

/** 初回なら注意を出して印を残し、true を返す。 */
function showNoticeOnce(deps: CliDeps): boolean {
  const marker = join(deps.configDir, NOTICE_MARKER);
  if (existsSync(marker)) return false;
  deps.stderr(PRIVACY_NOTICE);
  mkdirSync(deps.configDir, { recursive: true });
  writeFileSync(marker, new Date().toISOString());
  return true;
}

const ANSI = {
  reset: "\u001b[0m",
  bold: "\u001b[1m",
  red: "\u001b[31m",
  green: "\u001b[32m",
  dim: "\u001b[2m",
};

export function formatResolution(resolution: Resolution, color: boolean): string {
  const paint = (code: string, text: string): string =>
    color ? `${code}${text}${ANSI.reset}` : text;
  const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
  const ruleLabel = resolution.voting_rule === "MAJORITY" ? "過半数" : "全会一致";

  const unitBlock = (unit: JudgedUnit): string => {
    const display = UNITS.find((u) => u.id === unit.id)?.displayName ?? unit.id;
    const verdict =
      unit.verdict === "APPROVE" ? paint(ANSI.green, "賛成") : paint(ANSI.red, "反対");
    const lines = [
      `${paint(ANSI.bold, display)} ${paint(ANSI.dim, `(${unit.id}${unit.model === undefined ? "" : ` / ${unit.model}`})`)}  採点 ${signed(unit.score)} / 閾値 ${signed(unit.threshold)}  ${verdict}`,
      `  理由: ${unit.reasoning}`,
    ];
    if (unit.condition !== null) lines.push(`  付帯条件: ${unit.condition}`);
    return lines.join("\n");
  };

  const passed = resolution.final_decision === "PASSED";
  const decision = passed
    ? paint(ANSI.bold + ANSI.green, "可決")
    : paint(ANSI.bold + ANSI.red, "否決");
  const sections = [
    `議案: ${resolution.proposition}`,
    `採決規則: ${ruleLabel}`,
    resolution.units.map(unitBlock).join("\n\n"),
    `決議: ${decision}`,
  ];
  if (resolution.user_conditions.length > 0) {
    sections.push(
      `可決の付帯条件（あなたが履行する）:\n${resolution.user_conditions.map((c) => `  - ${c}`).join("\n")}`,
    );
  }
  return sections.join("\n\n");
}

export function defaultConfigDir(env: Record<string, string | undefined>): string {
  return (
    env["MAGI_CONFIG_DIR"] ?? join(env["XDG_CONFIG_HOME"] ?? join(homedir(), ".config"), "magi")
  );
}

if (import.meta.main) {
  loadDotEnv(); // R23
  const code = await run(process.argv.slice(2), {
    env: process.env,
    stdout: (text) => process.stdout.write(`${text}\n`),
    stderr: (text) => process.stderr.write(`${text}\n`),
    createScorer: (apiKey) => createGeminiScorer({ generate: geminiGenerate(apiKey) }),
    configDir: defaultConfigDir(process.env),
    color: process.stdout.isTTY === true && process.env["NO_COLOR"] === undefined,
  });
  process.exitCode = code;
}
