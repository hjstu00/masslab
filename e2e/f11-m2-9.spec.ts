import { admin, expect, login, newProjectWithSite, state, test, calculate } from "./helpers";

test.describe("F11 M2-9: 3D 주변 지면·세대 격자", () => {
  test("F11-H1 계산할 때 주변 공원·수면·도로 필지를 저장하고 3D 를 그린다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    const site = (await admin(`/rest/v1/sites?select=ground&project_id=eq.${id}`)).body[0];
    expect(site.ground.length).toBeGreaterThan(0);
    expect(site.ground.every((g: { kind: string }) => ["park", "water", "road"].includes(g.kind))).toBe(true);
    expect(site.ground.some((g: { kind: string }) => g.kind === "road")).toBe(true); // 시청 둘레는 도로
    await page.goto(`/viewer/${id}?r=1`);
    await expect(page.locator("canvas")).toHaveCount(1);
    // 주변 건물은 켜진 채로 시작하고 버튼으로 끈다(M2-17)
    const nb = page.getByRole("button", { name: /주변 건물 보기/ });
    await expect(nb).toHaveAttribute("aria-pressed", "true");
    await nb.click();
    await expect(nb).toHaveAttribute("aria-pressed", "false");
  });
});
