// Gemini による採点役。モデルと生成設定はここ 1 か所で定義し、CLI と試験で共有する。

import { GoogleGenAI } from "@google/genai";
import type { Scorer } from "../council.ts";
import { InvalidUnitReport, parseUnitReport, UNIT_REPORT_JSON_SCHEMA } from "../schema.ts";
import { buildSystemInstruction, buildUserPrompt } from "../units.ts";

/** 無料枠で使える Flash の最新（https://ai.google.dev/gemini-api/docs/pricing 2026-10-30 時点）。 */
export const MODEL = "gemini-3.8-flash";

/** 本番と試験で共有する生成設定。温度などは指定せず、モデルの既定値を使う。 */
export const GENERATION_CONFIG = {
  responseMimeType: "application/json",
  responseJsonSchema: UNIT_REPORT_JSON_SCHEMA,
} as const;

export interface GenerateRequest {
  model: string;
  contents: string;
  config: typeof GENERATION_CONFIG & { systemInstruction: string };
}

/** Gemini の呼び出し口。試験では偽物に差し替える。 */
export type Generate = (request: GenerateRequest) => Promise<{ text?: string | undefined }>;

export function geminiGenerate(apiKey: string): Generate {
  const client = new GoogleGenAI({ apiKey });
  return (request) => client.models.generateContent(request);
}

export interface GeminiScorerOptions {
  generate: Generate;
  model?: string;
  /** 429 のときの再送回数の上限（R10）。 */
  maxRetries?: number;
  /** 429 のときの最初の待ち時間。再送ごとに倍にする。 */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createGeminiScorer(options: GeminiScorerOptions): Scorer {
  const { generate, model = MODEL, maxRetries = 5, baseDelayMs = 2000, sleep = defaultSleep } = options;

  /** R10: 429 なら待ち時間を倍にしながら最大 maxRetries 回まで再送する。 */
  async function generateWithRetry(request: GenerateRequest): Promise<string | undefined> {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await generate(request)).text;
      } catch (error) {
        if (!isRateLimited(error) || attempt >= maxRetries) throw error;
        await sleep(baseDelayMs * 2 ** attempt);
      }
    }
  }

  return async (unit, proposition) => {
    const request: GenerateRequest = {
      model,
      contents: buildUserPrompt(proposition),
      config: { ...GENERATION_CONFIG, systemInstruction: buildSystemInstruction(unit) },
    };
    // R11: 出力が不正なら 1 回だけ取り直す。
    for (let attempt = 0; ; attempt++) {
      try {
        return parseText(await generateWithRetry(request));
      } catch (error) {
        if (!(error instanceof InvalidUnitReport) || attempt >= 1) throw error;
      }
    }
  };
}

function parseText(text: string | undefined): ReturnType<typeof parseUnitReport> {
  if (text === undefined) throw new InvalidUnitReport("出力が空", text);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InvalidUnitReport("出力が JSON ではない", text);
  }
  return parseUnitReport(raw);
}

function isRateLimited(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { status?: unknown }).status === 429;
}
