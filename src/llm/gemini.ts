// Gemini による採点役。モデルと生成設定はここ 1 か所で定義し、CLI と試験で共有する。

import { GoogleGenAI } from "@google/genai";

import { QuotaExhausted, type Scorer } from "../council.ts";
import {
  InvalidUnitReport,
  parseUnitReport,
  UNIT_REPORT_JSON_SCHEMA,
  type UnitReport,
} from "../schema.ts";
import { buildSystemInstruction, buildUserPrompt, type Unit } from "../units.ts";

/**
 * 採点に使うモデルの順。先頭が上限に達したら次へ移る（R28）。無料枠の上限はモデルごとに 1 日 20 リクエスト
 * （2026-11-02 の 429 の本文で確認）。3.8 と 3.6 は pricing の無料枠の一覧にある。3.7 は API のモデル一覧にあるが、
 * 無料枠の一覧には無い（https://ai.google.dev/gemini-api/docs/pricing 2026-10-30 時点）。
 */
export const MODELS: readonly string[] = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
];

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
  /** 試す順のモデル。既定は MODELS。 */
  models?: readonly string[];
  /** 429・503 のときの再送回数の上限（R10）。 */
  maxRetries?: number;
  /** 429・503 のときの最初の待ち時間。再送ごとに倍にする。サーバーが待ち時間を示せばそちらに従う。 */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** 現在時刻（ミリ秒）。試験で差し替える。 */
  now?: () => number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function createGeminiScorer(options: GeminiScorerOptions): Scorer {
  const {
    generate,
    models = MODELS,
    maxRetries = 5,
    baseDelayMs = 2000,
    sleep = defaultSleep,
    now = Date.now,
  } = options;
  /** 使えなくなったモデルと、再び試してよい時刻（R28）。402 は時刻が無限大なので戻らない。 */
  const exhausted = new Map<string, { until: number; error: QuotaExhausted }>();

  /** R10・R26: 429・503 なら再送する。サーバーが 60 秒を超えて待てと言うなら再送せずに QuotaExhausted を投げる。 */
  async function generateWithRetry(request: GenerateRequest): Promise<string | undefined> {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await generate(request)).text;
      } catch (error) {
        if (statusOf(error) === 402) {
          // R26: 前払いクレジットが尽きた。待っても直らない
          throw new QuotaExhausted(
            "前払いクレジットが尽きた（402）。AI Studio でクレジットを足すまで再送できない",
            Number.POSITIVE_INFINITY,
          );
        }
        if (!isRetryable(error)) throw error;
        const serverDelay = serverRetryDelayMs(error);
        if (serverDelay !== undefined && serverDelay > MAX_SERVER_WAIT_MS) {
          const minutes = Math.ceil(serverDelay / 60_000);
          throw new QuotaExhausted(
            `API の上限に達した（1 日の上限など）。${minutes} 分後まで再送できない`,
            serverDelay,
          );
        }
        if (attempt >= maxRetries) throw error;
        await sleep(serverDelay ?? baseDelayMs * 2 ** attempt);
      }
    }
  }

  /** R11: 出力が不正なら 1 回だけ取り直す。 */
  async function scoreWith(model: string, unit: Unit, proposition: string): Promise<UnitReport> {
    const request: GenerateRequest = {
      model,
      contents: buildUserPrompt(proposition),
      config: { ...GENERATION_CONFIG, systemInstruction: buildSystemInstruction(unit) },
    };
    for (let attempt = 0; ; attempt++) {
      try {
        return { ...parseText(await generateWithRetry(request)), model };
      } catch (error) {
        if (!(error instanceof InvalidUnitReport) || attempt >= 1) throw error;
      }
    }
  }

  /** R28・R29: 上限に達していないモデルを順に試す。全部が上限なら QuotaExhausted を投げる。 */
  return async (unit, proposition) => {
    for (const model of models) {
      const entry = exhausted.get(model);
      if (entry !== undefined && now() < entry.until) continue;
      try {
        return await scoreWith(model, unit, proposition);
      } catch (error) {
        if (!(error instanceof QuotaExhausted)) throw error;
        exhausted.set(model, { until: now() + error.retryAfterMs, error });
      }
    }
    const soonest = Math.min(...[...exhausted.values()].map((e) => e.until - now()));
    const until = Number.isFinite(soonest)
      ? `${Math.ceil(soonest / 60_000)} 分後まで再送できない`
      : "請求設定かクレジットを確かめるまで再送できない";
    throw new QuotaExhausted(
      `すべてのモデル（${models.join("・")}）が使えない（上限かクレジット切れ）。${until}`,
      soonest,
    );
  };
}

function parseText(text: string | undefined): UnitReport {
  if (text === undefined) throw new InvalidUnitReport("出力が空", text);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InvalidUnitReport("出力が JSON ではない", text);
  }
  return parseUnitReport(raw);
}

/** 再送する HTTP ステータス。429 は上限、503 は一時的な混雑（"high demand"）。 */
const RETRYABLE_STATUSES: ReadonlySet<unknown> = new Set([429, 503]);

/** サーバーが示す待ち時間がこれを超えたら、再送せずに諦める（R26）。 */
export const MAX_SERVER_WAIT_MS = 60_000;

function statusOf(error: unknown): unknown {
  return typeof error === "object" && error !== null
    ? (error as { status?: unknown }).status
    : undefined;
}

function isRetryable(error: unknown): boolean {
  return RETRYABLE_STATUSES.has(statusOf(error));
}

/** エラー本文の RetryInfo（例: "retryDelay":"28600s"）から待ち時間を読む。無ければ undefined。 */
function serverRetryDelayMs(error: unknown): number | undefined {
  const message = error instanceof Error ? error.message : String(error);
  const match = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(message);
  return match ? Number(match[1]) * 1000 : undefined;
}
