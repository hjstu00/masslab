import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F13 M2-12: 공사비 단가·걸린 시간", () => {
  test("F13-H1 공사비 단가를 바꾸면 저장되고, 그 단가로 계산하며, 걸린 시간이 보인다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("tab", { name: "건축개요" }).click();
    await expect(page.getByLabel("공사비 단가")).toHaveValue("260");
    await page.getByLabel("공사비 단가").fill("400");
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    await expect.poll(async () => Number((await admin(`/rest/v1/design_settings?select=cost_per_m2_manwon&project_id=eq.${id}`)).body[0]?.cost_per_m2_manwon)).toBe(400);

    await page.getByLabel("공사비 단가").fill("10");
    await expect(page.getByText("범위를 벗어난 값이 있어 저장하지 않았습니다.")).toBeVisible();
    await page.getByLabel("공사비 단가").fill("400");

    await page.getByRole("button", { name: "배치안 계산" }).click();
    await expect(page.getByRole("dialog", { name: "설정 확인" }).getByText("400만원/㎡")).toBeVisible();
    await page.getByRole("dialog", { name: "설정 확인" }).getByRole("button", { name: "취소" }).click();
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/^걸린 시간 (\d+초|\d+분 \d+초)$/)).toBeVisible();
    await expect(page.getByText("400만원/㎡", { exact: true })).toBeVisible(); // 입력 조건

    const r = (await admin(`/rest/v1/results?select=far_gfa_m2,metrics,runs!inner(project_id)&runs.project_id=eq.${id}&idx=eq.1`)).body[0];
    expect(r.metrics.cost_per_m2).toBe(400);
    expect(Math.abs(r.metrics.cost_kkrw - Number(r.far_gfa_m2) * 4000)).toBeLessThanOrEqual(40);

    await page.getByRole("link", { name: "1안" }).click();
    await expect(page.getByText(/공사비는 ㎡당 400만원/)).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
