import { expect, expectNoA11yViolations, state, test } from "./helpers";

test.describe("F03 개인용 자동 로그인", () => {
  test("F03-H1 로그인 없이 바로 쓴다 (소유자 계정 자동 로그인)", async ({ page }) => {
    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "프로젝트", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByRole("button", { name: "로그아웃" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("F03-N1 다른 계정 로그인 화면: 틀린 비밀번호", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("이메일").fill(state().users[0].email);
    await page.getByLabel("비밀번호").fill("wrong-password-123");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await expect(page.getByText("이메일 또는 비밀번호가 맞지 않습니다.")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("F03-N2 자동 로그인 API 는 외부 주소로 부르면 거부한다", async ({ request }) => {
    // 서버가 127.0.0.1 에만 열려 있어 실제 외부 접속은 불가. Host 를 바꿔 코드의 2차 방어도 확인한다.
    const r = await request.post("/api/auto-login", { headers: { host: "masslab.example.com" } });
    expect(r.status()).toBe(403);
  });
});
