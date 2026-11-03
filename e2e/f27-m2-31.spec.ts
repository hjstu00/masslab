import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F27 M2-31: 경사대지(지반고 직접 입력)", () => {
  test("F27-H1 꼭짓점 지반고와 인접대지 지반고를 넣으면 저장되고, 결과에 기준면과 동별 지반고가 나온다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    const terrain = async () => (await admin(`/rest/v1/sites?select=terrain&project_id=eq.${id}`)).body[0].terrain;

    await page.getByText(/^지반고\(경사대지\)/).click();
    await expect(page.getByText("(평지)")).toBeVisible();
    await page.getByLabel("꼭짓점 1", { exact: true }).fill("12");
    await page.getByLabel("꼭짓점 3", { exact: true }).fill("4");
    await page.getByLabel("인접대지 평균 지반고 (비우면 대지와 같음)").fill("0");
    await expect(page.getByText("(꼭짓점 2곳 입력)")).toBeVisible();
    await expect.poll(async () => (await terrain())?.adj).toBe(0); // 자동 저장
    const t = await terrain();
    expect(t.levels[0]).toBe(12);
    expect(t.levels[2]).toBe(4);
    expect(t.levels.filter((v: number | null) => v !== null)).toHaveLength(2);
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/꼭짓점 2곳 · 인접대지 0m/)).toBeVisible(); // 입력 조건
    const r = (await admin(`/rest/v1/results?select=layout,metrics,runs!inner(project_id)&runs.project_id=eq.${id}&idx=eq.1`)).body[0];
    expect(r.metrics.terrain.adj).toBe(0);
    expect(r.metrics.terrain.ref_north).toBeCloseTo((r.metrics.terrain.site + 0) / 2, 1);
    expect(r.layout.buildings.every((b: { ground?: number }) => typeof b.ground === "number" && b.ground >= 4 && b.ground <= 12)).toBe(true);

    await page.goto(`/projects/${id}/results/1`);
    await expect(page.getByRole("heading", { name: "경사대지" })).toBeVisible();
    await expect(page.getByText("일조 높이 기준면")).toBeVisible();
    await expectNoA11yViolations(page);

    // 모두 지우면 평지로 돌아간다
    await page.goto(`/projects/${id}/setup`);
    await page.getByText(/^지반고\(경사대지\)/).click();
    await page.getByRole("button", { name: "모두 지우기(평지)" }).click();
    await expect(page.getByText("(평지)")).toBeVisible();
    await expect.poll(terrain).toBeNull();
  });
});
