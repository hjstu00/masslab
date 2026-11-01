import fs from "node:fs";
import { expect, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F10 M2-8: 조망 점수·통합특별시 조례", () => {
  test("F10-H1 결과에 조망 점수가 나오고 세대별 표에 들어간다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await page.getByRole("tab", { name: "조망 점수" }).click();
    await expect(page.getByRole("list", { name: "조망 점수 비교" }).getByText(/점$/).first()).toBeVisible();
    await page.getByRole("link", { name: "1안" }).click();
    await expect(page.getByText(/^\d+(\.\d)?점 \/ 100$/)).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "세대별 일조" }).click()]);
    expect(fs.readFileSync((await dl.path())!).toString("utf8")).toContain("조망 점수(0~100)");
  });

  test("F10-H2 옛 광주 지역은 (구)광주광역시 조례와 확인 안내가 붙는다", async ({ page }) => {
    await login(page, state().users[0]);
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    await page.getByRole("textbox", { name: "주소 검색" }).fill("치평동 1200");
    await page.keyboard.press("Enter");
    const hit = page.getByRole("list", { name: "검색 결과" }).getByRole("button").filter({ hasText: "서구 치평동 1200" }).first();
    await hit.click();
    await expect(page.getByRole("link", { name: /\(구\)광주광역시 도시계획 조례/ })).toBeVisible();
    await expect(page.getByText(/현재 효력과 통합특별시 조례 제정 여부를 확인하세요/)).toBeVisible();
  });
});
