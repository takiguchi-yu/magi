// Cloudflare Workers AI による採点役。モデルと生成設定はここ 1 か所で定義し、公開サイトと試験で共有する。
// 仕様は .scratch/launch/spec.md（R1〜R9）。

import {
  buildSystemInstruction,
  buildUserPrompt,
  InvalidUnitReport,
  parseUnitReportText,
  QuotaExhausted,
  type Scorer,
  UNIT_REPORT_JSON_SCHEMA,
  type UnitReport,
} from "@magi/core";

export const MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** 1 日の無料枠（https://developers.cloudflare.com/workers-ai/platform/pricing/ ）。 */
export const FREE_NEURONS_PER_DAY = 10_000;

/** 1 応答の上限。出力が止まらないときに無料枠を使い込まないために付ける（推論なしの実測は 109 トークン）。 */
export const MAX_COMPLETION_TOKENS = 1024;

export interface RunInput {
  messages: { role: "system" | "user"; content: string }[];
  response_format: {
    type: "json_schema";
    json_schema: { name: string; schema: typeof UNIT_REPORT_JSON_SCHEMA; strict: boolean };
  };
  max_completion_tokens: number;
  chat_template_kwargs: { enable_thinking: boolean };
}

export interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  /** この応答で消費した neurons。実際の応答に付いていた（公式の出力スキーマには載っていない）。 */
  neurons?: number;
}

export interface RunOutput {
  choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: Usage;
}

/** Workers AI の呼び出し口。Workers の binding の `env.AI.run` と同じ形で、試験では偽物に差し替える。 */
export type Run = (model: string, input: RunInput) => Promise<RunOutput>;

export interface WorkersAiScorerOptions {
  run: Run;
  /** 混雑のときの再送回数の上限（R4）。 */
  maxRetries?: number;
  /** 混雑のときの最初の待ち時間。再送ごとに倍にする。 */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** 現在時刻（ミリ秒）。試験で差し替える。 */
  now?: () => number;
  /** R9: 1 応答ごとの使用量を受け取る。 */
  onUsage?: (usage: Usage) => void;
}

// エラーコード（https://developers.cloudflare.com/workers-ai/platform/errors/ ）。HTTP ではどちらも 429 なので、コードで見分ける。
const DAILY_QUOTA_CODE = 3036;
const CAPACITY_CODE = 3040;

/** binding のエラーは、文の先頭に「5007: No such model …」の形でコードが付く。無ければ undefined。 */
export function errorCodeOf(error: unknown): number | undefined {
  const match = /^(\d{4}):/.exec(error instanceof Error ? error.message : "");
  return match ? Number(match[1]) : undefined;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 次の UTC 0 時までのミリ秒。無料枠はこの時刻に戻る（料金ページ）。 */
export function msUntilUtcMidnight(now: number): number {
  const day = 86_400_000;
  return day - (now % day);
}

export function createWorkersAiScorer(options: WorkersAiScorerOptions): Scorer {
  const {
    run,
    maxRetries = 5,
    baseDelayMs = 2000,
    sleep = defaultSleep,
    now = Date.now,
    onUsage = () => {},
  } = options;

  async function runWithRetry(input: RunInput): Promise<RunOutput> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run(MODEL, input);
      } catch (error) {
        const code = errorCodeOf(error);
        if (code === DAILY_QUOTA_CODE) {
          throw new QuotaExhausted(
            "Workers AI の 1 日の無料枠を使い切った。UTC の 0 時（日本時間の 9 時）に戻る",
            msUntilUtcMidnight(now()),
          );
        }
        if (error instanceof Error && error.message.includes("JSON Mode couldn't be met")) {
          throw new InvalidUnitReport("スキーマどおりの出力を得られなかった", undefined);
        }
        if (code !== CAPACITY_CODE || attempt >= maxRetries) throw error;
        await sleep(baseDelayMs * 2 ** attempt);
      }
    }
  }

  async function scoreOnce(input: RunInput): Promise<UnitReport> {
    const output = await runWithRetry(input);
    if (output.usage !== undefined) onUsage(output.usage);
    return { ...parseUnitReportText(output.choices?.[0]?.message?.content), model: MODEL };
  }

  return async (unit, proposition) => {
    const input: RunInput = {
      messages: [
        { role: "system", content: buildSystemInstruction(unit) },
        { role: "user", content: buildUserPrompt(proposition) },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "unit_report", schema: UNIT_REPORT_JSON_SCHEMA, strict: true },
      },
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      // 推論を使うと 1 採点に約 71 秒かかり、理由と食い違う採点も返ったので切る（.scratch/launch/gemma-trial.md）
      chat_template_kwargs: { enable_thinking: false },
    };
    try {
      return await scoreOnce(input);
    } catch (error) {
      if (!(error instanceof InvalidUnitReport)) throw error;
      return scoreOnce(input); // R6・R7
    }
  };
}
