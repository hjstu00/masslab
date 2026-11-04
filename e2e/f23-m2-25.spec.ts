import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

type Pt = [number, number];
const lw = (r: Pt[]) => ["0", "LWPOLYLINE", "8", "A", "90", String(r.length), "70", "1", ...r.flatMap(([x, y]) => ["10", x.toFixed(1), "20", y.toFixed(1)])];

test.describe("F23 M2-25: 나의 동평면", () => {
  test("F23-H1 mm·회전된 동평면 DXF 를 읽어 장축을 맞추고, 동평면 두 개로 놓은 안이 모두 결과에 나온다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    // 50m × 14m 동(700㎡)에 세대 4개, mm 단위, 30° 돌림
    const r = Math.PI / 6;
    const rot = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [(x * Math.cos(r) - y * Math.sin(r)) * 1000 + 5e6, (x * Math.sin(r) + y * Math.cos(r)) * 1000 + 2e6]);
    const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const dxf = ["0", "SECTION", "2", "ENTITIES", ...lw(rot(rect(0, 0, 50, 14))),
      ...[0, 1, 2, 3].flatMap((i) => lw(rot(rect(1 + i * 12, 1, 11 + i * 12, 13)))), "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
    await page.getByRole("tab", { name: "동타입" }).click();
    await page.getByLabel("동평면 DXF 불러오기").setInputFiles({ name: "my-plan.dxf", mimeType: "application/dxf", buffer: Buffer.from(dxf) });
    await expect(page.getByText(/나의 동평면: 700㎡, 세대 도형 4개, mm 도면으로 보고 1\/1000 로 줄임/)).toBeVisible();
    await expect(page.getByLabel("나의 동평면 층당 세대수")).toHaveValue("4");
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    const plan = async () => (await admin(`/rest/v1/design_settings?select=custom_plan&project_id=eq.${id}`)).body[0].custom_plan?.[0];
    await expect.poll(async () => (await plan())?.unitsPerFloor).toBe(4);
    const xs = ((await plan()).coords as Pt[]).map((p) => p[0]), ys = ((await plan()).coords as Pt[]).map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(50, 0); // 장축이 가로로 맞춰짐
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(14, 0);
    // 두 번째 동평면(M2-34): 24m × 24m 타워에 세대 4개. 앞의 것을 바꾸지 않고 뒤에 붙는다
    const tower = ["0", "SECTION", "2", "ENTITIES", ...lw(rect(0, 0, 24, 24)),
      ...[[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([i, j]) => lw(rect(1 + i * 12, 1 + j * 12, 11 + i * 12, 11 + j * 12))), "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
    await page.getByLabel("동평면 DXF 불러오기").setInputFiles({ name: "tower-plan.dxf", mimeType: "application/dxf", buffer: Buffer.from(tower) });
    await expect(page.getByRole("list", { name: "고른 나의 동평면" }).getByRole("listitem")).toHaveCount(2);
    const all = async () => (await admin(`/rest/v1/design_settings?select=custom_plan&project_id=eq.${id}`)).body[0].custom_plan;
    await expect.poll(async () => (await all())?.map((c: { name: string }) => c.name)).toEqual(["my-plan", "tower-plan"]);
    await expectNoA11yViolations(page);

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.locator("article").filter({ hasText: "my-plan" }).first()).toBeVisible();
    await expect(page.locator("article").filter({ hasText: "tower-plan" }).first()).toBeVisible();
    const rows = (await admin(`/rest/v1/results?select=shape,metrics,runs!inner(project_id)&runs.project_id=eq.${id}`)).body;
    expect(rows.some((x: { shape: string; metrics: { units_per_floor: number } }) => x.shape === "custom" && x.metrics.units_per_floor === 4)).toBe(true);
    expect(rows.some((x: { shape: string; metrics: { shape_name?: string } }) => x.shape === "custom2" && x.metrics.shape_name === "tower-plan")).toBe(true);

    // 하나 빼기
    await page.goto(`/projects/${id}/setup`);
    await page.getByRole("tab", { name: "동타입" }).click();
    await page.getByRole("button", { name: "나의 동평면 빼기: tower-plan" }).click();
    await expect.poll(async () => (await all())?.map((c: { name: string }) => c.name)).toEqual(["my-plan"]);
  });
});
