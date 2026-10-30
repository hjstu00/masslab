import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1, // 같은 테스트 계정과 DB 를 쓰므로 순서대로
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    channel: "chrome", // 설치된 Chrome 사용(브라우저 내려받기 없음)
    viewport: { width: 1440, height: 900 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    screenshot: "only-on-failure",
  },
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  webServer: { command: "npm run dev -- -p 3000", url: "http://localhost:3000/login", reuseExistingServer: true, timeout: 180_000 },
});
