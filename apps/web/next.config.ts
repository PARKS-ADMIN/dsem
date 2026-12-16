import path from "node:path";
import type { NextConfig } from "next";

// 배포 번호: 화면이 열려 있는 동안 새 배포가 나오면 "새 버전이 있습니다" 배너 (D-076)
const APP_VERSION = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`;

const nextConfig: NextConfig = {
  env: { APP_VERSION },
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@mes/core"],
  turbopack: {
    // 모노레포 루트 (pnpm-workspace.yaml 위치)
    root: path.join(import.meta.dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
