import { expect, expectNoA11yViolations, login, state, test } from "./helpers";

test.describe("F02 지난 프로젝트 보기", () => {
  test("F02-H1·H2 목록, 검색, 상태 탭, 결과로 이동", async ({ page }) => {
    await login(page, state().users[0]); // F01 에서 만든 프로젝트가 있다
    await page.goto("/projects");
    const rows = page.getByRole("table", { name: "프로젝트 목록" }).getByRole("row");
    await expect(rows.nth(1)).toContainText("태평로1가 31");
    await expectNoA11yViolations(page);

    await page.getByLabel("이름이나 번호로 찾기").fill("없는이름");
    await expect(page.getByText("아직 만든 프로젝트가 없어요.")).toBeVisible();
    await page.getByLabel("이름이나 번호로 찾기").fill("태평로");
    await expect(rows.nth(1)).toContainText("태평로");

    await page.getByRole("tab", { name: "완료" }).click();
    await expect(rows.nth(1)).toContainText("완료");
    await rows.nth(1).click();
    await expect(page).toHaveURL(/\/projects\/[^/]+$/);
  });

  test("F02-E1 새 사용자는 빈 목록 안내를 본다", async ({ page }) => {
    await login(page, state().users[1]);
    await page.goto("/projects");
    await expect(page.getByText("아직 만든 프로젝트가 없어요.")).toBeVisible();
    await expect(page.getByRole("button", { name: "첫 프로젝트 만들기" })).toBeVisible();
  });
});
