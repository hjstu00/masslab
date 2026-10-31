import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F07 M2-5: 인접도로 자동설정·일조·알림", () => {
  test("F07-H1 지적도로 도로 폭을 채우고, 계산 뒤 일조 지표와 완료 알림을 본다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByText(/인접도로 직접설정/).click();
    await page.getByRole("button", { name: "지적도로 자동설정" }).click();
    await expect(page.getByText(/지적도의 도로 필지 폭으로 채웠습니다/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/인접도로 직접설정 \([1-9]\d*개 변 지정\)/)).toBeVisible();

    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 90_000 });
    const site = (await admin(`/rest/v1/sites?select=roads&project_id=eq.${id}`)).body[0];
    expect(site.roads.some((w: number) => w >= 4 && w <= 100)).toBe(true);

    await page.getByRole("tab", { name: "평균 일조시간" }).click();
    await expect(page.getByRole("list", { name: "평균 일조시간 비교" }).getByText(/시간$/).first()).toBeVisible();

    const bell = page.getByRole("button", { name: /^알림 \d+$/ });
    await expect(bell).not.toHaveAccessibleName("알림 0");
    await bell.click();
    await expect(page.getByRole("list", { name: "알림 목록" }).getByText("계산 완료").first()).toBeVisible();
    await expectNoA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "알림 0", exact: true })).toBeVisible();

    await page.getByRole("link", { name: "1안" }).click();
    await expect(page.getByText("평균 일조시간(동지)")).toBeVisible();
    await expect(page.getByText(/^\d+(\.\d)?시간$/)).toBeVisible();
  });

  test("F07-N1 로그인 없이 도로 API 는 401", async ({ request }) => {
    const r = await request.post("/api/geo/roads", { data: { ring: [[126.97, 37.56], [126.98, 37.56], [126.98, 37.57]] } });
    expect(r.status()).toBe(401);
  });
});
