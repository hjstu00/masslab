import { admin, calculate, expect, expectNoA11yViolations, login, state, test } from "./helpers";

test.describe("F36 M2-48: 배치 키트", () => {
  test("F36-H1 배치 전략 두 개와 조망 변을 고르면 저장되고, 계산 결과에 전략 이름·조망 세대 비율·안내가 나온다", async ({ page }) => {
    test.setTimeout(300_000);
    await login(page, state().users[0]);
    await page.route("**/api/geo/parcel-at**", async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, address: "서울특별시 중랑구 신내동 1", zone: "제3종일반주거지역", keywords: [] } });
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

    await page.getByRole("tab", { name: "배치 전략" }).click();
    await page.getByRole("checkbox", { name: /최소 주동 \+ 조망 1열/ }).check();
    await page.getByRole("checkbox", { name: /경계부 저층/ }).check();
    const edges = page.getByRole("group", { name: "조망 대상 변" });
    await expect(edges).toBeVisible();
    await edges.getByRole("checkbox").first().check();
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    const kit = async () => (await admin(`/rest/v1/design_settings?select=layout_kit&project_id=eq.${id}`)).body[0]?.layout_kit;
    await expect.poll(async () => { const k = await kit(); return k && [k.strategies.map((x: { id: string }) => x.id).sort(), k.viewEdges]; })
      .toEqual([["haeahn-min-view", "seoul-skyline"], [0]]);

    await page.reload();
    await page.getByRole("tab", { name: "배치 전략" }).click();
    await expect(page.getByRole("checkbox", { name: /최소 주동 \+ 조망 1열/ })).toBeChecked();
    await expect(page.getByRole("group", { name: "조망 대상 변" }).getByRole("checkbox").first()).toBeChecked();
    await page.screenshot({ path: test.info().outputPath("setup.png"), fullPage: true });
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 180_000 });
    await expect(page.getByText("해안 · 최소 주동 + 조망 1열").first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("results.png"), fullPage: true });
    const run = (await admin(`/rest/v1/runs?select=results(idx,metrics)&project_id=eq.${id}&order=created_at.desc&limit=1`)).body[0];
    const hit = run.results.find((r: { metrics: { strategy?: { id: string } } }) => r.metrics?.strategy?.id === "haeahn-min-view");
    expect(hit).toBeTruthy();
    expect(hit.metrics.view_target_pct).toBeGreaterThanOrEqual(0);

    await page.goto(`/projects/${id}/results/${hit.idx}`);
    await expect(page.getByText("해안 · 최소 주동 + 조망 1열").first()).toBeVisible();
    await expect(page.getByText("조망 세대 비율", { exact: true })).toBeVisible(); // 건축 개요 표의 항목(설명 문장에도 같은 말이 있다)
    await expect(page.getByText(/해당 사무소의 설계가 아닙니다/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("result.png"), fullPage: true });
    await expectNoA11yViolations(page);
  });

  test("F36-N1 로그인 없이는 401, 로그인하면 키트 파일의 전략 16개(사무소·사례·규칙, 2판 M2-49)를 준다", async ({ page, request }) => {
    expect((await request.get("/api/layoutkit")).status()).toBe(401);
    await login(page, state().users[0]);
    const res = await page.request.get("/api/layoutkit");
    expect(res.status()).toBe(200);
    const kit = await res.json();
    expect(kit.file).toMatch(/^layoutkit_\d{8}(_\d{4})?\.json$/);
    expect(kit.strategies).toHaveLength(16);
    expect(new Set(kit.strategies.map((s: { firm: string }) => s.firm)))
      .toEqual(new Set(["해안", "ANU", "희림", "디에이", "건원", "나우동인", "정림", "서울 신속통합기획"]));
    const min = kit.strategies.find((s: { id: string }) => s.id === "haeahn-min-view");
    expect(min).toMatchObject({ name: "최소 주동 + 조망 1열", rank: "view", rules: { fewest: true, viewFirst: true, angles: "south15" } });
    expect(min.cases.length).toBeGreaterThan(0);
    // 2판 규칙: 통경축 목록·짧은 방향·위치, 직사각 마당, 남동·남서, 통경축 옆 낮추기. 1판 객체 축은 목록으로 읽는다
    const by = (id: string) => kit.strategies.find((s: { id: string }) => s.id === id);
    expect(by("junglim-south-axes").rules.axis).toEqual([{ width: 13, dir: "short", at: -0.17 }, { width: 10, dir: "short", at: 0.17 }]);
    expect(by("junglim-big-yard").rules.openCenter).toEqual({ area: 0.26, ratio: 2.9 });
    expect(by("heerim-south-cross").rules.angles).toBe("south30");
    expect(by("seoul-axis-low").rules.edgeLow.from).toBe("axis");
    expect(by("haeahn-axis").rules.axis).toEqual([{ width: 30, dir: "view" }]);
  });

  test("F36-N2 전략은 10개까지만 고를 수 있다(엔진 한도)", async ({ page }) => {
    await login(page, state().users[0]);
    await page.route("**/api/geo/parcel-at**", async (route) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, address: "서울특별시 중랑구 신내동 1", zone: "제3종일반주거지역", keywords: [] } });
    });
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "새 프로젝트" }).click();
    await page.getByRole("button", { name: "시작", exact: true }).click();
    await page.waitForURL(/\/setup$/);
    const map = page.getByRole("application", { name: /지도/ });
    await expect(map).toBeVisible();
    await page.waitForTimeout(1500); // 지도 초기화
    await map.click();
    await expect(page.getByText("서울특별시 중랑구 신내동 1").first()).toBeVisible();
    await page.getByRole("tab", { name: "배치 전략" }).click();
    const boxes = page.getByRole("group", { name: "배치 전략" }).getByRole("checkbox");
    await expect(boxes).toHaveCount(16);
    for (let i = 0; i < 10; i++) await boxes.nth(i).check();
    await expect(page.getByRole("status").filter({ hasText: "10개 골랐습니다" })).toBeVisible();
    await expect(boxes.nth(10)).toBeDisabled();
    await expect(boxes.nth(0)).toBeEnabled(); // 고른 것은 뺄 수 있다
    await boxes.nth(0).uncheck();
    await expect(boxes.nth(10)).toBeEnabled();
  });
});
