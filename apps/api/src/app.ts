// API の振る舞い。採点役を引数で受け取り、入力の検査・採決・エラーの対応づけを行う。
// 仕様は .scratch/api/spec.md（R1〜R10）。

import {
  convene,
  CouncilError,
  QuotaExhausted,
  type Scorer,
  type Unit,
  UNITS,
  type VotingRule,
} from "@magi/core";
import { Hono } from "hono";

export interface AppDeps {
  scorer: Scorer;
  units?: readonly Unit[];
  /** 採決の締め切り（ミリ秒）。画面の転送の待ち時間（180 秒）より短くする（R20）。 */
  timeoutMs?: number;
}

/** R20: 採決の締め切りの既定値。 */
export const DEFAULT_TIMEOUT_MS = 150_000;

class VoteTimeout extends Error {}

/** 採決を締め切りまで待つ。締め切りを過ぎても裏の採点は止められないので、そのまま走り切る。 */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new VoteTimeout()), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** R7: detail には失敗したユニットだけを書き、Gemini の生のエラー文は出さない（サーバーのログに出す）。 */
const failedUnits = (error: CouncilError): string => error.failures.map((f) => f.unitId).join("・");

/** R9: RFC 9457 の problem details で返す。 */
function problem(
  status: number,
  title: string,
  detail: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ type: "about:blank", title, status, detail }), {
    status,
    headers: { "content-type": "application/problem+json", ...headers },
  });
}

/** R6: 上限で止まったユニットのうち、いちばん早く再開できるまでの秒数。分からなければ undefined。 */
function retryAfterSeconds(error: CouncilError): number | undefined {
  const waits = error.failures.flatMap((f) =>
    f.error instanceof QuotaExhausted && Number.isFinite(f.error.retryAfterMs)
      ? [f.error.retryAfterMs]
      : [],
  );
  return waits.length === 0 ? undefined : Math.ceil(Math.min(...waits) / 1000);
}

export function createApp({
  scorer,
  units = UNITS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: AppDeps): Hono {
  const app = new Hono();

  // R10
  app.get("/health", (c) => c.json({ status: "ok" }));

  app.post("/resolutions", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    // R3
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return problem(
        400,
        "本文が JSON のオブジェクトではない",
        '本文は {"proposition": "…", "unanimous": false} の形の JSON にしてください',
      );
    }
    const { proposition, unanimous } = body as Record<string, unknown>;
    // R4
    if (typeof proposition !== "string" || proposition.trim() === "") {
      return problem(
        400,
        "議案が空",
        "proposition に、現状を変えて 1 つの行動を実行するか否かを問う 1 文を入れてください",
      );
    }
    // R5
    if (unanimous !== undefined && typeof unanimous !== "boolean") {
      return problem(
        400,
        "unanimous が真偽値ではない",
        "unanimous は true か false にしてください",
      );
    }
    const rule: VotingRule = unanimous === true ? "UNANIMOUS" : "MAJORITY"; // R2

    try {
      const work = convene(proposition.trim(), rule, units, scorer);
      return c.json(await withTimeout(work, timeoutMs)); // R1
    } catch (error) {
      if (error instanceof VoteTimeout) {
        // R20
        return problem(
          504,
          "採決が時間内に終わらなかった",
          `採決が ${Math.round(timeoutMs / 1000)} 秒以内に終わらなかった。Gemini が混雑しているか上限で待っている可能性がある。少し待ってから送り直してください`,
        );
      }
      if (error instanceof CouncilError) {
        console.error(error.message); // 生のエラー文はサーバーのログにだけ出す
        if (error.quotaExhausted) {
          // R6
          const seconds = retryAfterSeconds(error);
          return problem(
            503,
            "採点役が使えない",
            `すべてのモデルが上限かクレジット切れで使えない（${failedUnits(error)}）。詳しくは API のサーバーのログを見てください`,
            seconds === undefined ? {} : { "retry-after": String(seconds) },
          );
        }
        // R7
        return problem(
          502,
          "採点に失敗した",
          `採点に失敗したユニット: ${failedUnits(error)}。詳しくは API のサーバーのログを見てください`,
        );
      }
      throw error;
    }
  });

  // R8: 想定外のエラーは中身を返さない
  app.onError((error) => {
    console.error(error); // 応答には中身を返さず、サーバーのログにだけ残す
    return problem(500, "サーバーの内部エラー", "採決の途中で想定外のエラーが起きた");
  });
  app.notFound(() => problem(404, "見つからない", "この URL の API はありません"));

  return app;
}
