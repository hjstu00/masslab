import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test, calculate } from "./helpers";

test.describe("F01 AI 배치안 만들기", () => {
  test("F01-H1~H3 대지 선택 → 계산 → 결과 → 상세 → 3D", async ({ page }) => {
    const [a] = state().users;
    await login(page, a);
    await expectNoA11yViolations(page);
    const id = await newProjectWithSite(page);
    await expect(page.getByLabel("용도지역")).toHaveValue("일반상업지역");
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: "배치안 10개" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("완료", { exact: true })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("link", { name: "1안" }).click();
    await expect(page.getByRole("heading", { name: "1안 건축 개요" })).toBeVisible();
    await expect(page.locator("dl").getByText(/\d+세대/).first()).toBeVisible(); // 건축 개요 표(접힌 층수 조절의 미리 계산 말고)
    await expectNoA11yViolations(page);
    await page.getByRole("navigation", { name: "배치안 이동" }).getByRole("link", { name: "2안" }).click();
    await expect(page.getByRole("heading", { name: "2안 건축 개요" })).toBeVisible();

    await page.goto(`/viewer/${id}?r=1`);
    await expect(page.getByRole("img", { name: /1안 3D/ })).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(1);
  });

  test("F01-E1 계산 버튼 두 번 → run 1개", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.getByRole("dialog", { name: "설정 확인" }).getByRole("button", { name: "계산 시작" }).dblclick();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    const runs = await admin(`/rest/v1/runs?select=id&project_id=eq.${id}`);
    expect(runs.body).toHaveLength(1);
    // 두 번째 클릭이 창 뒤 지도에 떨어져도 대지가 바뀌지 않는다
    expect((await admin(`/rest/v1/sites?select=address&project_id=eq.${id}`)).body[0].address).toBe("서울특별시 중구 태평로1가 31");
  });

  test("F01-E2 계산 중 새로고침해도 완료로 바뀐다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await page.reload();
    await expect(page.getByRole("heading", { name: "배치안 10개" })).toBeVisible({ timeout: 60_000 });
  });

  test("F01-E3 다른 사용자는 남의 프로젝트를 열 수 없다", async ({ page, browser }) => {
    const [a, b] = state().users;
    await login(page, a);
    const id = await newProjectWithSite(page);
    const ctx = await browser.newContext();
    const pb = await ctx.newPage();
    await login(pb, b);
    await pb.goto(`/projects/${id}`);
    await expect(pb.getByText("프로젝트를 찾을 수 없습니다")).toBeVisible();
    await expect(pb.getByText("태평로1가")).toHaveCount(0);
    await ctx.close();
  });

  test("F01-E4 390px 폭에서 가로 스크롤이 없다", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page, state().users[0]);
    for (const url of ["/", "/projects"]) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(sw, `${url} 가로 넘침`).toBeLessThanOrEqual(cw);
    }
    await ctx.close();
  });

  test("F01-N1 범위를 벗어난 값이 있으면 계산을 막고 이유를 보여 준다 (BUG-002)", async ({ page }) => {
    await login(page, state().users[0]);
    await newProjectWithSite(page);
    await page.getByRole("tab", { name: "건축개요" }).click();
    await page.getByLabel("최저층수").fill("30");
    await expect(page.getByText(/범위로 입력하세요/)).toBeVisible();
    await expect(page.getByRole("button", { name: "배치안 계산" })).toBeDisabled();
    await expect(page.getByText("범위를 벗어난 값을 고쳐야 계산할 수 있습니다.")).toBeVisible();
    await page.getByLabel("최저층수").fill("5");
    await expect(page.getByRole("button", { name: "배치안 계산" })).toBeEnabled();
  });

  test("F01-H4 키보드만으로 주소 검색해 대지를 고른다 (BUG-004)", async ({ page }) => {
    await login(page, state().users[0]);
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    await page.getByRole("textbox", { name: "주소 검색" }).fill("태평로1가 31");
    await page.keyboard.press("Enter");
    const first = page.getByRole("list", { name: "검색 결과" }).getByRole("button").first();
    await expect(first).toContainText("태평로1가 31");
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("서울특별시 중구 태평로1가 31").first()).toBeVisible();
    await expect(page.getByLabel("용도지역")).toHaveValue("일반상업지역");
  });

  test("F01-H5 결과 10안의 동수·층수 조합이 모두 다르다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 60_000 });
    // 카드마다 '건물종류·동타입 + 동수·층수'(추천이면 동타입이 섞이므로 동타입까지 묶어 비교)
    const combos = await page.locator("article").evaluateAll((as) => as.map((a) => [...a.querySelectorAll("dd")].map((d) => d.textContent).filter((t) => t && /동 ·|판상|타워|복도/.test(t)).join(" | ")));
    expect(combos.length).toBeGreaterThan(1);
    expect(new Set(combos).size).toBe(combos.length);
  });

  test("F01-E5 좁은 화면에서도 메뉴 버튼으로 주 메뉴에 간다 (BUG-003)", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page, state().users[0]);
    await page.getByRole("button", { name: "메뉴" }).click();
    await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "프로젝트" }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await ctx.close();
  });

  test("F01-N3 로그인 없이 필지 API 는 401", async ({ request }) => {
    const r = await request.get("/api/geo/parcel-at?lon=126.9779&lat=37.5663");
    expect(r.status()).toBe(401);
  });
});
