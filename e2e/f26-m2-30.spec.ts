import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F26 M2-30: 동별 층수 조절", () => {
  test("F26-H1 결과 안의 동 층수를 고치면 미리 계산하고, 다시 평가하면 새 PLANNING 프로젝트에 같은 층당 세대수로 센다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    const src = (await admin(`/rest/v1/results?select=idx,layout,metrics,runs!inner(project_id)&runs.project_id=eq.${id}&idx=eq.1`)).body[0];
    const floors = src.layout.buildings.map((b: { floors: number }) => b.floors) as number[];
    const upf = src.metrics.units_per_floor as number;

    await page.goto(`/projects/${id}/results/1`);
    await page.getByText("동별 층수 조절", { exact: true }).click();
    const run = page.getByRole("button", { name: "이 층수로 다시 평가" });
    await expect(run).toBeDisabled(); // 바꾼 것이 없으면 누를 수 없다
    const first = page.getByLabel("1동 층수");
    await expect(first).toHaveValue(String(floors[0]));
    const next = floors[0] > 1 ? floors[0] - 1 : 2;
    await first.fill("0");
    await expect(page.getByText("층수는 1~80 사이 정수로 넣으세요.")).toBeVisible();
    await expect(run).toBeDisabled();
    await first.fill(String(next));
    const want = upf * (floors.reduce((a, f) => a + f, 0) - floors[0] + next);
    await expect(page.getByText(new RegExp(`미리 계산: 용적률 .*${want.toLocaleString("ko-KR")}세대`))).toBeVisible();
    await expectNoA11yViolations(page);

    await run.click();
    await page.waitForURL((u) => /\/projects\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith(id));
    const plan = page.url().split("/projects/")[1];
    await expect(page.getByRole("heading", { name: /배치안 1개/ })).toBeVisible({ timeout: 120_000 });
    const proj = (await admin(`/rest/v1/projects?select=type,name&id=eq.${plan}`)).body[0];
    expect(proj).toEqual({ type: "PLANNING", name: expect.stringMatching(/1안 층수 조절$/) });
    const r = (await admin(`/rest/v1/results?select=households,layout,metrics,runs!inner(project_id)&runs.project_id=eq.${plan}`)).body[0];
    expect(r.layout.buildings.map((b: { floors: number }) => b.floors)).toEqual([next, ...floors.slice(1)]);
    expect(r.households).toBe(want);
    expect(r.metrics.units_given).toBe(true);
    await page.getByRole("link", { name: "1안" }).first().click();
    await expect(page.getByRole("heading", { name: "검토 결과 (층수를 고친 배치안)" })).toBeVisible();
    await expect(page.getByRole("img", { name: "1안 배치도" }).getByText("1", { exact: true })).toBeVisible(); // 동 번호
    // 원래 결과는 그대로
    expect((await admin(`/rest/v1/results?select=id,runs!inner(project_id)&runs.project_id=eq.${id}`)).body.length).toBeGreaterThan(1);
  });
});
