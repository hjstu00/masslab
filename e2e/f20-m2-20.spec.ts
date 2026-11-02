import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

type Pt = [number, number];

test.describe("F20 M2-20: 인접공지 자동 찾기", () => {
  test("F20-H1 대지에 붙은 공원 필지만 인접공지영역으로 더하고, 두 번 눌러도 겹치지 않는다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    const site = (await admin(`/rest/v1/sites?select=local&project_id=eq.${id}`)).body[0].local as Pt[];
    const [x0, x1] = [Math.min(...site.map((p) => p[0])), Math.max(...site.map((p) => p[0]))];
    const y1 = Math.max(...site.map((p) => p[1]));
    const rect = (ya: number, yb: number): Pt[] => [[x0, ya], [x1, ya], [x1, yb], [x0, yb]];
    // 지적도 응답을 바꾼다: 북쪽에 붙은 공원, 붙어 있지만 대지(대)인 필지, 멀리 떨어진 공원
    await page.route("**/api/geo/cadastral", (route) => route.fulfill({ json: { truncated: false, parcels: [
      { jibun: "1공", coords: rect(y1, y1 + 30) },
      { jibun: "2대", coords: rect(y1, y1 + 10) },
      { jibun: "3공", coords: rect(y1 + 200, y1 + 230) },
    ] } }));
    const open = async () => (await admin(`/rest/v1/sites?select=open_spaces&project_id=eq.${id}`)).body[0].open_spaces as Pt[][];

    await page.getByRole("button", { name: "인접공지 자동 찾기" }).click();
    await expect(page.getByRole("status").filter({ hasText: /^1공\(공원\) — 1곳을 더했습니다/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "인접공지영역 목록" }).getByText(/^인접공지영역 1/)).toBeVisible();
    await expect.poll(async () => (await open()).length).toBe(1);
    expect((await open())[0]).toEqual(rect(y1, y1 + 30));
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "인접공지 자동 찾기" }).click();
    await expect(page.getByRole("status").filter({ hasText: /0곳을 더했습니다/ })).toBeVisible();
    expect(await open()).toHaveLength(1);
  });
});
