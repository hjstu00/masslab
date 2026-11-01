import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F12 M2-11: 자동 저장·요약·지도 토글·레이어·목록 쪽", () => {
  test("F12-H1 조건은 자동 저장되고, 초기화하면 기본값으로 돌아간다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("tab", { name: "건축개요" }).click();
    await page.getByLabel("최고층수").fill("20");
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    await expect.poll(async () => (await admin(`/rest/v1/design_settings?select=max_floors&project_id=eq.${id}`)).body[0]?.max_floors).toBe(20);
    await page.reload();
    await page.getByRole("tab", { name: "건축개요" }).click();
    await expect(page.getByLabel("최고층수")).toHaveValue("20");

    await page.getByLabel("최고층수").fill("99");
    await expect(page.getByText("범위를 벗어난 값이 있어 저장하지 않았습니다.")).toBeVisible();
    await page.getByRole("button", { name: "조건 초기화" }).click();
    await expectNoA11yViolations(page);
    await page.getByRole("dialog", { name: "조건 초기화" }).getByRole("button", { name: "초기화" }).click();
    await expect(page.getByLabel("최고층수")).toHaveValue("25");
    await expect.poll(async () => (await admin(`/rest/v1/design_settings?select=max_floors&project_id=eq.${id}`)).body[0]?.max_floors).toBe(25);

    await page.getByRole("button", { name: "저장하고 나가기" }).click();
    await page.waitForURL(/\/projects$/);
  });

  test("F12-H2 계산 전 설정 확인, 지도/지적도 전환, 입력개요 레이어, 카드 일조시간", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("button", { name: "지적도" }).click();
    await expect(page.getByRole("button", { name: "지적도" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "배치안 계산" }).click();
    const dlg = page.getByRole("dialog", { name: "설정 확인" });
    await expect(dlg.getByText("서울특별시 중구 태평로1가 31", { exact: false })).toBeVisible();
    await expect(dlg.getByText(/추천 \(판상·타워형 섞어 시도\)/)).toBeVisible();
    await expectNoA11yViolations(page);
    await dlg.getByRole("button", { name: "취소" }).click();
    await expect(dlg).toHaveCount(0);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.locator("article").first().getByText(/^\d+\.\d시간$/)).toBeVisible();
    const fig = page.locator("figure").filter({ has: page.getByRole("img", { name: /입력개요/ }) });
    await fig.getByRole("checkbox", { name: "1안 배치" }).check();
    await expect(fig.locator("svg polygon")).not.toHaveCount(1); // 대지 + 1안 동들
    await fig.getByRole("checkbox", { name: "인접도로" }).uncheck();
    await expect(fig.getByRole("checkbox", { name: "인접도로" })).not.toBeChecked();
  });

  test("F12-H3 프로젝트가 20개를 넘으면 목록이 쪽으로 나뉜다", async ({ page }) => {
    const u = state().users[1];
    const have = (await admin(`/rest/v1/projects?select=id&user_id=eq.${u.id}&deleted_at=is.null`)).body.length;
    if (have <= 20) {
      await admin("/rest/v1/projects", { method: "POST", body: JSON.stringify(Array.from({ length: 21 - have }, () => ({ user_id: u.id, type: "AI" }))) });
    }
    await login(page, u);
    await page.goto("/projects");
    const pager = page.getByRole("navigation", { name: "쪽 이동" });
    await expect(pager).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(20);
    await pager.getByRole("button", { name: "2" }).click();
    await expect(pager.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("tbody tr")).not.toHaveCount(20);
    await expectNoA11yViolations(page);
  });
});
