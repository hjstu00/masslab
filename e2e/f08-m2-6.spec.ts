import fs from "node:fs";
import { expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F08 M2-6: 조례 한도·주변 건물 일조·세대별 일조·파일", () => {
  test("F08-H1 서울 조례 기본값 → 주변 건물 반영 계산 → 세대별 일조 → 파일 화면", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    // 태평로1가 31 = 서울 일반상업지역: 서울특별시 도시계획 조례 제44조 60%, 제48조 800%(서울도심 600%)
    await expect(page.getByRole("link", { name: /서울특별시 도시계획 조례 제44조·제48조/ })).toBeVisible();
    await expect(page.getByText(/서울도심: 600퍼센트/)).toBeVisible();
    await page.getByRole("tab", { name: "건축개요" }).click();
    await expect(page.getByLabel("건폐율")).toHaveValue("60");
    await expect(page.getByLabel("용적률")).toHaveValue("800");
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/^[1-9]\d*동 반영 \(실제 높이 \d+동\)$/)).toBeVisible();

    await page.getByRole("link", { name: "1안" }).click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "세대별 일조" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/_1안_세대별일조\.xlsx$/);
    expect(fs.readFileSync((await dl.path())!).toString("utf8")).toContain("08~16시 합계");

    await page.goto("/files");
    const row = page.getByRole("list", { name: "결과 파일" }).getByRole("listitem").filter({ hasText: "태평로1가 31" }).first();
    await expect(row).toBeVisible();
    const [rep] = await Promise.all([page.waitForEvent("download"), row.getByRole("button", { name: "건축개요 보고서" }).click()]);
    expect(rep.suggestedFilename()).toMatch(/_건축개요\.xlsx$/);
    await expectNoA11yViolations(page);
  });

  test("F08-N1 로그인 없이 주변 건물 API 는 401", async ({ request }) => {
    const r = await request.post("/api/geo/buildings", { data: { ring: [[126.97, 37.56], [126.98, 37.56], [126.98, 37.57]] } });
    expect(r.status()).toBe(401);
  });
});
