import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @magi/core は .ts のまま公開しているので、Next.js にトランスパイルさせる
  transpilePackages: ["@magi/core"],
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
