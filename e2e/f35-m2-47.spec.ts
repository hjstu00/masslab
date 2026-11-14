import { calculate, expect, expectNoA11yViolations, login, state, test } from "./helpers";

test.describe("F35 M2-47: 용도지역 건축제한", () => {
  test("F35-H1 제1종일반주거지역: 기본 최고 4층, 추천은 4층 이하 다세대만, 법규 검토에 건축제한이 나온다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    // 필지 조회 응답의 용도지역만 제1종일반주거지역으로 바꾼다(경계·면적은 실제 응답). 국토계획법 시행령 별표4: 4층 이하, 아파트 제외
    await page.route("**/api/geo/parcel-at**", async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, address: "서울특별시 중랑구 신내동 1", zone: "제1종일반주거지역", keywords: [] } });
    });
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    const id = page.url().split("/projects/")[1].split("/")[0];
    const map = page.getByRole("application", { name: /지도/ });
    await expect(map).toBeVisible();
    await page.waitForTimeout(1500); // 지도 초기화
    await map.click();
    await expect(page.getByText("서울특별시 중랑구 신내동 1").first()).toBeVisible();

    await page.getByRole("tab", { name: "건축개요" }).click();
    await expect(page.getByLabel("최고층수")).toHaveValue("4");
    await expect(page.getByLabel("최저층수")).toHaveValue("1");
    await expect(page.getByText(/아파트는 지을 수 없습니다.*별표 4.*추천은 이 한도 안에서만/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("setup.png"), fullPage: true });
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await page.goto(`/projects/${id}/results/1`);
    await expect(page.getByText(/다세대주택/).first()).toBeVisible();
    const law = page.getByRole("region", { name: /법규 검토/ });
    await expect(law).toBeVisible();
    const item = law.getByRole("listitem").filter({ hasText: "용도지역 건축제한" });
    await expect(item).toContainText("제1종일반주거지역");
    await expect(item).toContainText("별표 4");
    await expect(item).not.toContainText("지을 수 없습니다. 이 안"); // 추천 결과는 한도 안이라 경고가 아니다
    await page.screenshot({ path: test.info().outputPath("result.png"), fullPage: true });
    await expectNoA11yViolations(page);
  });
});
