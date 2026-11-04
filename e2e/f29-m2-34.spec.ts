import { admin, calculate, expect, expectNoA11yViolations, login, state, test } from "./helpers";

test.describe("F29 M2-34: 위치에 맞는 법규 적용", () => {
  test("F29-H1 서울 정비구역 대지: 인동간격 0.5H(서울 건축조례), 정남 기준 선택, 결과에 법규 검토가 나온다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    // 필지 조회 응답의 주소·용도지역·토지이용계획만 서울 3종 주거 정비구역으로 바꾼다(경계·면적은 실제 응답)
    await page.route("**/api/geo/parcel-at**", async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, address: "서울특별시 중랑구 신내동 1", zone: "제3종일반주거지역", keywords: ["주택재건축정비구역"] } });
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
    await expect(page.getByLabel("인동거리 계수")).toHaveValue("0.5");
    await expect(page.getByText(/서울특별시 건축 조례 제35조 제4항.*0\.5H 이상/)).toBeVisible();
    await page.getByRole("tab", { name: "기본설정" }).click();
    await expect(page.getByText("이 대지는 토지이용계획에 정비구역이 있습니다", { exact: false })).toBeVisible();
    await expect(page.getByRole("radio", { name: "정북방향 기준" })).toBeChecked();
    await page.getByRole("radio", { name: /정남방향 기준/ }).check();
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    const row = async () => (await admin(`/rest/v1/design_settings?select=north_sunlight,sunlight_south,building_spacing&project_id=eq.${id}`)).body[0];
    await expect.poll(row).toMatchObject({ north_sunlight: true, sunlight_south: true, building_spacing: 0.5 });
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await page.goto(`/projects/${id}/results/1`);
    const law = page.getByRole("region", { name: /법규 검토/ });
    await expect(law).toBeVisible();
    const item = (title: string) => law.getByRole("listitem").filter({ hasText: title });
    await expect(item("진입도로 폭")).toBeVisible();
    await expect(item("국민주택규모(전용 85㎡ 이하) 비율")).toBeVisible();
    await expect(item("주민공동시설 총량")).toContainText("× 1.25");
    await expect(law.getByText(/규정 제25조/).first()).toBeVisible();
    // 정남 기준을 골랐으므로 '정비구역이면 정남 기준 가능' 안내는 나오지 않는다
    await expect(item("일조 기준 방향")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
});
