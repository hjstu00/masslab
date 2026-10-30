import { expect, expectNoA11yViolations, login, state, test } from "./helpers";

test.describe("F03 로그인·계정", () => {
  test("F03-E1 로그인하지 않으면 로그인 화면으로", async ({ page }) => {
    await page.goto("/projects");
    await expect(page).toHaveURL(/\/login$/);
    await expectNoA11yViolations(page);
  });

  test("F03-N1 틀린 비밀번호", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("이메일").fill(state().users[0].email);
    await page.getByLabel("비밀번호").fill("wrong-password-123");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await expect(page.getByText("이메일 또는 비밀번호가 맞지 않습니다.")).toBeVisible();
  });

  test("F03-N2 짧은 비밀번호로 가입하면 요청 전에 막는다", async ({ page }) => {
    let signupCalled = false;
    page.on("request", (r) => r.url().includes("/auth/v1/signup") && (signupCalled = true));
    await page.goto("/login");
    await page.getByRole("button", { name: "계정 만들기" }).click();
    await page.getByLabel("이메일").fill("short@example.com");
    await page.getByLabel("비밀번호").fill("1234");
    await page.getByRole("button", { name: "계정 만들기" }).last().click();
    await expect(page.getByText("비밀번호는 8자 이상이어야 합니다.")).toBeVisible();
    expect(signupCalled).toBe(false);
  });

  test("F03-H1·H2 로그인 → 로그아웃 → 보호 화면 차단", async ({ page }) => {
    await login(page, state().users[0]);
    await page.getByRole("button", { name: "로그아웃" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
  });
});
