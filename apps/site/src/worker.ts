// 公開サイトの入口。/api/* を API に渡し、それ以外は Cloudflare が書き出した画面（apps/web/out）を返す。
// 仕様は .scratch/launch/site-spec.md。

import { createApp } from "@magi/api/app";
import { DAILY_VOTES } from "@magi/core";
import { createGeminiScorer, geminiGenerate, MODELS } from "@magi/gemini";
import { DurableObject } from "cloudflare:workers";
import { Hono } from "hono";

import { nextJstMidnight, take, type Tally, visitorKey } from "./quota.ts";

/** その日の回数を持つ。サイト全体で 1 つだけ作り、同時に届いた議案も順に数える。 */
export class VoteCounter extends DurableObject {
  async take(visitor: string, now: number) {
    const { kv } = this.ctx.storage;
    const { tally, admission } = take(kv.get<Tally>("tally"), visitor, now, DAILY_VOTES);
    kv.put("tally", tally);
    await this.ctx.storage.setAlarm(nextJstMidnight(now));
    return admission;
  }

  /** R4: 日が替わったら、次の採決を待たずに記録を消す。 */
  override alarm(): void {
    this.ctx.storage.kv.delete("tally");
  }
}

let site: Hono | undefined;

/** 組み立ては最初の 1 回だけにする（CPU 時間を抑えるため）。env は同じ版の Worker の間は変わらない。 */
function siteFor(env: Env): Hono {
  site ??= createSite(env);
  return site;
}

function createSite(env: Env): Hono {
  const api = createApp({
    // R12: 費用と質が変わらないよう、ほかのモデルには切り替えない
    scorer: createGeminiScorer({
      generate: geminiGenerate(env.GEMINI_API_KEY),
      models: MODELS.slice(0, 1),
    }),
    admit: async (request) => {
      const now = Date.now();
      const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
      const visitor = await visitorKey(ip, env.IP_HASH_SECRET, now);
      return env.VOTE_COUNTER.getByName("site").take(visitor, now);
    },
  });
  return new Hono().mount("/api", api.fetch); // R10
}

export default {
  fetch: (request, env) => siteFor(env).fetch(request),
} satisfies ExportedHandler<Env>;
