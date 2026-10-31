import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

// 중부원점(EPSG:5186) 100m × 100m 사각형. 서울시청 부근(198,047 / 551,863).
const square = (x0: number, y0: number) => ["0", "SECTION", "2", "ENTITIES", "0", "LWPOLYLINE", "8", "SITE", "90", "4", "70", "1",
  "10", `${x0}`, "20", `${y0}`, "10", `${x0 + 100}`, "20", `${y0}`, "10", `${x0 + 100}`, "20", `${y0 + 100}`, "10", `${x0}`, "20", `${y0 + 100}`,
  "0", "ENDSEC", "0", "EOF"].join("\r\n");

test.describe("F09 M2-7: 지구단위계획구역 안내·DXF 사업영역", () => {
  test("F09-H1 서울시청 필지는 지구단위계획구역 안내가 뜬다", async ({ page }) => {
    await login(page, state().users[0]);
    await newProjectWithSite(page);
    await expect(page.getByText("지구단위계획구역 안의 대지입니다")).toBeVisible();
    await expect(page.getByText(/서울시청사부지 지구단위계획구역/).first()).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("F09-H2 중부원점 DXF 로 사업영역을 불러오고, 좌표계가 틀리면 막는다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    const file = { name: "site.dxf", mimeType: "application/dxf", buffer: Buffer.from(square(198100, 551700)) };
    await page.getByLabel("DXF 좌표계").selectOption("EPSG:5179");
    await page.getByLabel("DXF 불러오기").setInputFiles(file);
    await expect(page.getByText(/대한민국 밖입니다/)).toBeVisible();

    await page.getByLabel("DXF 좌표계").selectOption("EPSG:5186");
    await page.getByLabel("DXF 불러오기").setInputFiles(file);
    await expect(page.getByText("서울특별시 중구 일대 DXF 사업영역")).toBeVisible();
    await expect.poll(async () => (await admin(`/rest/v1/sites?select=address,area_m2,pnus&project_id=eq.${id}`)).body[0]?.address).toContain("DXF 사업영역");
    const site = (await admin(`/rest/v1/sites?select=area_m2,pnus&project_id=eq.${id}`)).body[0];
    expect(site.pnus).toEqual([]);
    expect(Math.abs(Number(site.area_m2) - 10000)).toBeLessThan(30); // 좌표계 축척 차이(0.04%) 안
    await expect(page.getByRole("link", { name: /서울특별시 도시계획 조례/ })).toBeVisible(); // 시군구를 읽어 조례 표가 붙는다
  });
});
