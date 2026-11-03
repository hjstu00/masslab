import { expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F16 M2-15: 조례 단서 구역 판정", () => {
  test("F16-H1 토지이용계획에 단서 구역이 있으면 알리고, 값 적용을 고를 수 있다", async ({ page }) => {
    await login(page, state().users[0]);
    // 서울 태평로1가: 단서는 '서울도심'(도면으로만 정한 구역)이라 판정하지 않는다
    await newProjectWithSite(page);
    await expect(page.getByText("단서 해당", { exact: true })).toHaveCount(0);
    // M2-29: 판정 못 한 단서는 접힌 목록에서 '해당함'으로 직접 적용한다
    await page.getByRole("tab", { name: "건축개요" }).click();
    await page.getByText(/자동 판정 못 한 단서 \d+개/).click();
    const apply = page.getByRole("button", { name: /^해당함: 용적률 \d+% 적용$/ });
    const pct = (await apply.textContent())!.match(/(\d+)%/)![1];
    await apply.click();
    await expect(page.getByLabel("용적률")).toHaveValue(pct);
    await expect(page.getByRole("button", { name: `해당함: 용적률 ${pct}% 적용됨` })).toBeDisabled();
    await expectNoA11yViolations(page);

    // 필지 조회 응답의 주소·용도지역·토지이용계획만 광명시 지구단위계획구역으로 바꾼다(경계·면적은 실제 응답)
    await page.route("**/api/geo/parcel-at**", async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, address: "경기도 광명시 철산동 1", zone: "제2종일반주거지역", keywords: ["제1종지구단위계획구역"] } });
    });
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    const map = page.getByRole("application", { name: /지도/ });
    await expect(map).toBeVisible();
    await page.waitForTimeout(1500); // 지도 초기화
    await map.click();
    await expect(page.getByText("경기도 광명시 철산동 1").first()).toBeVisible();
    await page.getByRole("tab", { name: "건축개요" }).click();
    await expect(page.getByLabel("용적률")).toHaveValue("240");
    await expect(page.getByText("단서 해당", { exact: true })).toBeVisible();
    await expect(page.getByText(/'지구단위계획'이\(가\) 있어 용적률 단서/)).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "용적률 250% 적용" }).click();
    await expect(page.getByLabel("용적률")).toHaveValue("250");
    await expect(page.getByRole("button", { name: "용적률 250% 적용됨" })).toBeDisabled();
  });
});
