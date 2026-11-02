import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F14 M2-13: 주차대수 지역 구분·조례", () => {
  test("F14-H1 서울은 특별시 기준, 수원은 수원시 주택 조례로 계산한다", async ({ page }) => {
    await login(page, state().users[0]);
    await newProjectWithSite(page);
    await expect(page.getByText("규정 제27조 가목(특별시)", { exact: true })).toBeVisible();

    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    const id = page.url().split("/projects/")[1].split("/")[0];
    await page.getByRole("textbox", { name: "주소 검색" }).fill("수원시 팔달구 효원로 241");
    await page.keyboard.press("Enter");
    await page.getByRole("list", { name: "검색 결과" }).getByRole("button").first().click();
    await expect(page.getByText(/규정 제27조 나목.*\+ 수원시 주택 조례 제5조의2/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("link", { name: "조례 원문" })).toHaveAttribute("href", /ordinSeq=2126287/);
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 300_000 });
    const rows = (await admin(`/rest/v1/results?select=households,metrics,runs!inner(project_id)&runs.project_id=eq.${id}`)).body;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.metrics.parking_rule).toContain("수원시 주택 조례");
      expect(r.metrics.parking).toBeGreaterThanOrEqual(Math.ceil(r.households * 1.2)); // 60㎡ 이하도 세대당 1.2대
    }
  });
});
