import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

/** 手元の API のサーバーの場所（.scratch/api/spec.md の R13）。既定は apps/api の既定のポート。 */
const apiUrl = process.env["MAGI_API_URL"] ?? "http://localhost:8787";

const shared: NextConfig = {
  // @magi/core は .ts のまま公開しているので、Next.js にトランスパイルさせる
  transpilePackages: ["@magi/core"],
};

/**
 * 開発サーバーは /api/* を手元の API へ転送する（CORS を要らなくするため）。
 * ビルドは静的な HTML に書き出す。公開サイトでは同じ Worker（apps/site）が /api/* を受けるので、転送は要らない。
 */
export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return { ...shared, output: "export" };
  return {
    ...shared,
    experimental: {
      // 転送の待ち時間。既定の 30 秒では、採点役が上限で待って再送するときに足りない
      proxyTimeout: 180_000,
    },
    rewrites: async () => [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }],
  };
}
