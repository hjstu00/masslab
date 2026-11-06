import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test, calculate } from "./helpers";

test.describe("F04 M2: 합필·상세설정·동타입·결과 지표·인접도로", () => {
  test("F04-H1 맞닿은 필지를 더해 합필한다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    // 대지 저장은 화면 표시 직후 비동기로 끝나므로 DB 에 들어올 때까지 기다린다
    let before = 0;
    await expect.poll(async () => (before = (await admin(`/rest/v1/sites?select=area_m2&project_id=eq.${id}`)).body[0]?.area_m2)).toBeTruthy();
    await page.getByLabel("합필: 맞닿은 필지를 더 고르기").check();
    // 지적도는 빈틈없이 땅을 나누므로, 대지 가운데에서 바깥으로 가며 처음 만나는 필지는 대지와 맞닿아 있다.
    const map = page.getByRole("application", { name: /지도/ });
    const box = (await map.boundingBox())!;
    for (let dx = 40; dx < box.width / 2 - 10; dx += 30) {
      await map.click({ position: { x: box.width / 2 + dx, y: box.height / 2 } });
      await page.waitForTimeout(400); // 지도는 250ms 안의 두 번째 클릭을 더블클릭(확대)으로 본다
      await expect(page.getByText("필지를 찾는 중…")).toHaveCount(0);
      if (await page.getByText(/외 1필지/).count()) break;
    }
    await expect(page.getByText("서울특별시 중구 태평로1가 31 외 1필지")).toBeVisible();
    await expect.poll(async () => (await admin(`/rest/v1/sites?select=pnus&project_id=eq.${id}`)).body[0].pnus.length).toBe(2);
    const site = (await admin(`/rest/v1/sites?select=area_m2,pnus&project_id=eq.${id}`)).body[0];
    expect(Number(site.area_m2)).toBeGreaterThan(Number(before));

    // 이미 고른 필지(대지 가운데)를 다시 누르면 필지 API 없이 바로 안내한다(M2-43)
    let calls = 0;
    page.on("request", (r) => { if (r.url().includes("/api/geo/parcel-at")) calls++; });
    await page.waitForTimeout(400);
    await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.getByText(/이미 대지에 포함된 필지입니다/)).toBeVisible();
    expect(calls).toBe(0);
  });

  test("F04-H2 상세설정 4탭 → 타워 Y형·세대비율 → 결과 그래프·상세 17항목", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    for (const t of ["기본설정", "건축개요", "동타입", "세대타입"]) await expect(page.getByRole("tab", { name: t })).toBeVisible();

    await page.getByRole("tab", { name: "세대타입" }).click();
    await page.getByLabel("세대 1 비율").fill("40");
    await expect(page.getByText("세대 비율 합계가 90%입니다. 100%로 맞추세요.")).toBeVisible();
    await expect(page.getByRole("button", { name: "배치안 계산" })).toBeDisabled();
    await page.getByLabel("세대 2 비율").fill("60");
    await expect(page.getByText("합계 100%")).toBeVisible();

    await page.getByRole("tab", { name: "동타입" }).click();
    await page.getByLabel("타워 Y형", { exact: true }).check();
    await expect(page.getByLabel("타워 Y형 층당 세대수")).toHaveValue("4");
    await expectNoA11yViolations(page);

    await page.getByText(/인접도로 직접설정/).click();
    await page.getByLabel("변 1 · ", { exact: false }).fill("3");

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/타워 Y형/).first()).toBeVisible();
    await expect(page.getByText("변1 3m")).toBeVisible();
    await page.getByRole("tab", { name: "주차대수" }).click();
    await expect(page.getByRole("list", { name: "주차대수 비교" }).getByText(/\d대$/).first()).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("link", { name: "1안" }).click();
    await expect(page.getByRole("heading", { name: "1안 건축 개요" })).toBeVisible();
    for (const k of ["실사용대지면적", "총 주차대수", "추정공사비", "평균층수", "기준층고", "총 세대수"]) await expect(page.getByText(k, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "세대비율" })).toBeVisible();
    await expect(page.getByText(/59㎡ · [\d,]+세대 \(/)).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
