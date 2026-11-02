import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

type Pt = [number, number];
const lw = (r: Pt[]) => ["0", "LWPOLYLINE", "8", "A", "90", String(r.length), "70", "1", ...r.flatMap(([x, y]) => ["10", x.toFixed(3), "20", y.toFixed(3)])];
const txt = ([x, y]: Pt, s: string) => ["0", "TEXT", "8", "A", "10", x.toFixed(3), "20", y.toFixed(3), "40", "2", "1", s];

test.describe("F22 M2-24: 배치안 DXF 검토(CAD 변환)", () => {
  test("F22-H1 CAD 배치안을 불러오면 PLANNING 프로젝트로 그 배치를 평가하고 위반을 보여 준다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });

    const site = (await admin(`/rest/v1/sites?select=local&project_id=eq.${id}`)).body[0].local as Pt[];
    const [cx, cy] = [site.reduce((s, p) => s + p[0], 0) / site.length, site.reduce((s, p) => s + p[1], 0) / site.length];
    const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const dxf = ["0", "SECTION", "2", "ENTITIES",
      ...lw(site), // 대지 외곽선: 다른 도형을 감싸므로 동으로 보지 않는다
      ...lw(rect(cx - 30, cy - 20, cx + 30, cy - 8)), ...txt([cx, cy - 14], "12F"),
      ...lw(rect(cx - 30, cy + 10, cx + 30, cy + 22)),
      "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
    await page.getByLabel("배치안 DXF 좌표계").selectOption("EPSG:5179");
    await page.getByLabel("배치안 DXF 검토").setInputFiles({ name: "layout.dxf", mimeType: "application/dxf", buffer: Buffer.from(dxf) });

    await page.waitForURL((u) => /\/projects\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith(id));
    const plan = page.url().split("/projects/")[1];
    await expect(page.getByRole("heading", { name: /배치안 1개/ })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/^배치안 검토: 기준 위반/)).toBeVisible();
    const proj = (await admin(`/rest/v1/projects?select=type,name&id=eq.${plan}`)).body[0];
    expect(proj).toEqual({ type: "PLANNING", name: expect.stringMatching(/배치안 검토$/) });
    const r = (await admin(`/rest/v1/results?select=layout,metrics,building_count,runs!inner(project_id)&runs.project_id=eq.${plan}`)).body[0];
    expect(r.building_count).toBe(2);
    expect(r.layout.buildings.map((b: { floors: number }) => b.floors)).toEqual([12, 25]); // 글자 없는 동은 최고층수
    expect(r.metrics.layout_import).toBe(true);
    expect(Array.isArray(r.metrics.checks)).toBe(true);
    await expectNoA11yViolations(page);

    await page.getByRole("link", { name: "1안" }).first().click();
    await expect(page.getByRole("heading", { name: "검토 결과 (불러온 배치안)" })).toBeVisible();
    // AI 결과는 그대로 남는다
    expect((await admin(`/rest/v1/results?select=id,runs!inner(project_id)&runs.project_id=eq.${id}`)).body.length).toBeGreaterThan(1);
  });
});
