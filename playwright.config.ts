import { defineConfig } from "@playwright/test";

// 테스트는 자기 서버를 따로 띄운다(M2-46). 예전에는 3000 에 떠 있는 서버를 그대로 써서, MASSLAB 을 켜 둔 채 돌리면
// 고친 소스가 아니라 예전 빌드(평소 실행은 build 모드, M2-43)를 테스트했다. 빌드 폴더도 따로(.next-test) 둬 개발 서버와 섞이지 않는다.
// 브이월드는 서버가 대신 부르므로(src/lib/vworld.ts 의 VWORLD_DOMAIN) 포트가 달라도 된다
const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1, // 같은 테스트 계정과 DB 를 쓰므로 순서대로
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome", // 설치된 Chrome 사용(브라우저 내려받기 없음)
    viewport: { width: 1440, height: 900 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    screenshot: "only-on-failure",
  },
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  webServer: {
    command: `npm run dev -- -p ${PORT}`, url: `http://127.0.0.1:${PORT}/login`, reuseExistingServer: false, timeout: 180_000,
    // MASSLAB_TEST: 세션 없이 API 를 직접 부른 기록도 테스트로 표시된다(eventlog.ts)
    env: { MASSLAB_DIST: ".next-test", MASSLAB_TEST: "1" },
  },
});
