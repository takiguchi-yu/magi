import type { NextConfig } from "next";

/** API のサーバーの場所（.scratch/api/spec.md の R13）。既定は apps/api の既定のポート。 */
const apiUrl = process.env["MAGI_API_URL"] ?? "http://localhost:8787";

const nextConfig: NextConfig = {
  // @magi/core は .ts のまま公開しているので、Next.js にトランスパイルさせる
  transpilePackages: ["@magi/core"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // 転送の待ち時間。既定の 30 秒では、採点役が上限で待って再送するときに足りない
    proxyTimeout: 180_000,
  },
  // 画面と同じオリジンの /api/* を API のサーバーへ転送する（CORS を要らなくするため）
  rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
