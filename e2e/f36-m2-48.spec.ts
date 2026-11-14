import { expect, login, state, test } from "./helpers";

test.describe("F36 M2-48: 배치 키트", () => {
  test("F36-N1 로그인 없이는 401, 로그인하면 키트 파일의 전략 7개(사무소·사례·규칙)를 준다", async ({ page, request }) => {
    expect((await request.get("/api/layoutkit")).status()).toBe(401);
    await login(page, state().users[0]);
    const res = await page.request.get("/api/layoutkit");
    expect(res.status()).toBe(200);
    const kit = await res.json();
    expect(kit.file).toMatch(/^layoutkit_\d{8}(_\d{4})?\.json$/);
    expect(kit.strategies).toHaveLength(7);
    expect(new Set(kit.strategies.map((s: { firm: string }) => s.firm))).toEqual(new Set(["해안", "ANU", "희림", "디에이", "정림", "서울 신속통합기획"]));
    const min = kit.strategies.find((s: { id: string }) => s.id === "haeahn-min-view");
    expect(min).toMatchObject({ name: "최소 주동 + 조망 1열", rank: "view", rules: { fewest: true, viewFirst: true, angles: "south15" } });
    expect(min.cases.length).toBeGreaterThan(0);
  });
});
