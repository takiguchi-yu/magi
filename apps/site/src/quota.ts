// 公開サイトの 1 日の回数の数え方。保存の仕組みを知らない純粋な関数だけを置く。
// 仕様は .scratch/launch/site-spec.md（R1〜R6）。

import type { Admission } from "@magi/api/app";

export interface Limits {
  perVisitor: number;
  site: number;
}

/** その日の記録。visitors の鍵は利用者のハッシュ（visitorKey）。 */
export interface Tally {
  day: string;
  total: number;
  visitors: Record<string, number>;
}

const DAY_MS = 86_400_000;
const JST_OFFSET_MS = 9 * 3_600_000;

/** 日本時間の日付（例: 2026-12-27）。 */
export const jstDay = (now: number): string =>
  new Date(now + JST_OFFSET_MS).toISOString().slice(0, 10);

/** 日本時間の次の 0 時（ミリ秒の時刻）。 */
export const nextJstMidnight = (now: number): number =>
  now + DAY_MS - ((now + JST_OFFSET_MS) % DAY_MS);

/** R1〜R4: 1 回と数えてよければ、数えた後の記録を返す。上限なら記録は変えない。日が替わっていれば 0 から数える。 */
export function take(
  previous: Tally | undefined,
  visitor: string,
  now: number,
  limits: Limits,
): { tally: Tally; admission: Admission } {
  const day = jstDay(now);
  const tally: Tally = previous?.day === day ? previous : { day, total: 0, visitors: {} };
  const used = tally.visitors[visitor] ?? 0;
  const retryAfterMs = nextJstMidnight(now) - now;
  if (tally.total >= limits.site) {
    return { tally, admission: { ok: false, scope: "site", retryAfterMs } };
  }
  if (used >= limits.perVisitor) {
    return { tally, admission: { ok: false, scope: "visitor", retryAfterMs } };
  }
  return {
    tally: {
      day,
      total: tally.total + 1,
      visitors: { ...tally.visitors, [visitor]: used + 1 },
    },
    admission: { ok: true },
  };
}

/** R6: IPv6 は先頭 64 ビット、IPv4 はそのまま。 */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const front = head === "" ? [] : head.split(":");
  const back = tail === undefined || tail === "" ? [] : tail.split(":");
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - front.length - back.length);
  return [...front, ...Array.from({ length: zeros }, () => "0"), ...back]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
}

/** R5: 利用者を見分ける値。日付を混ぜるので、別の日の記録と突き合わせられない。 */
export async function visitorKey(ip: string, secret: string, now: number): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${jstDay(now)}|${networkOf(ip)}`),
  );
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
