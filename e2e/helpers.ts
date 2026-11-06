import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(__dirname, "..");
export const STATE = path.join(__dirname, ".auth", "state.json");

export type User = { id: string; email: string; password: string };
export type State = { users: [User, User]; workerPid?: number };

export function env(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

// 관리자 키로 Supabase 를 직접 부른다(테스트 계정 관리·DB 확인용). 테스트 코드에서만 쓴다.
export async function admin(p: string, init: RequestInit = {}) {
  const e = env();
  const res = await fetch(e.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "") + p, {
    ...init,
    headers: { apikey: e.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${e.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

export const state = (): State => JSON.parse(fs.readFileSync(STATE, "utf8"));

export async function login(page: Page, u: User) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(u.email);
  await page.getByLabel("비밀번호").fill(u.password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await expect(page.getByRole("banner")).toBeVisible(); // 좁은 화면에서는 이메일이 숨겨지므로 헤더로 확인
}

// 새 프로젝트를 만들고 지도 가운데(서울시청 필지)를 대지로 고른다. 프로젝트 id 를 돌려준다.
export async function newProjectWithSite(page: Page) {
  await page.goto("/");
  await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
  await page.getByRole("button", { name: "시작", exact: true }).click();
  await page.waitForURL(/\/projects\/[^/]+\/setup$/);
  const map = page.getByRole("application", { name: /지도/ });
  await expect(map).toBeVisible();
  await page.waitForTimeout(1500); // 지도 초기화
  await map.click();
  await expect(page.getByText("서울특별시 중구 태평로1가 31")).toBeVisible();
  const id = page.url().split("/projects/")[1].split("/")[0];
  // 화면에 주소가 떠도 대지 저장(sites)과 이름 저장은 그 뒤에 끝난다. DB 를 바로 읽는 테스트가 가끔 빈 값을 읽었다(F20)
  await expect.poll(async () => (await admin(`/rest/v1/projects?select=name,sites(project_id)&id=eq.${id}`)).body[0])
    .toMatchObject({ name: expect.stringContaining("태평로1가 31"), sites: expect.anything() });
  return id;
}

// 배치안 계산: 계산 버튼 → 설정 확인 창의 '계산 시작'
export async function calculate(page: Page) {
  await page.getByRole("button", { name: "배치안 계산" }).click();
  await page.getByRole("dialog", { name: "설정 확인" }).getByRole("button", { name: "계산 시작" }).click();
}

export async function expectNoA11yViolations(page: Page) {
  // 색 전환(transition) 중간 색을 대비 검사가 잡지 않도록, 진행 중인 애니메이션이 끝난 뒤 검사한다.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const r = await new AxeBuilder({ page }).exclude(".ol-viewport").analyze(); // 지도 캔버스 내부는 OpenLayers 소관
  const bad = r.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length}곳) ${v.nodes[0]?.target}`)).toEqual([]);
}

// 모든 테스트: 콘솔 오류와 5xx 응답이 있으면 실패
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      // 4xx 응답(틀린 비밀번호 등 예상된 거절)은 브라우저가 콘솔에 남기므로 제외. 5xx 는 아래에서 따로 잡는다.
      page.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && problems.push(`console: ${m.text()}`));
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("response", (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
