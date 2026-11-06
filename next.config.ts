import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 실행기의 build 모드(runtime.mjs start)는 .next-prod 에 빌드한다. 테스트·개발 서버의 .next 와 섞이지 않게
  distDir: process.env.MASSLAB_DIST || ".next",
};

export default nextConfig;
