import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F15 M2-14: 배치제한영역 하나씩 지우기·옮기기", () => {
  test("F15-H1 목록에서 하나만 지우고, 편집 모드에서 끌어 옮긴다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    const map = page.getByRole("application", { name: /지도/ });
    const box = (await map.boundingBox())!;
    const [cx, cy] = [box.width / 2, box.height / 2];
    const polygon = async (pts: [number, number][]) => {
      for (const [x, y] of pts.slice(0, -1)) { await map.click({ position: { x, y } }); await page.waitForTimeout(300); }
      const [x, y] = pts.at(-1)!;
      await map.dblclick({ position: { x, y } });
    };
    const restricted = async () => (await admin(`/rest/v1/sites?select=restricted&project_id=eq.${id}`)).body[0].restricted as [number, number][][];
    for (const dx of [-120, 60]) {
      await page.getByRole("button", { name: "배치제한영역 그리기" }).click();
      await polygon([[cx + dx, cy - 30], [cx + dx + 60, cy - 30], [cx + dx + 60, cy + 30], [cx + dx, cy + 30]]);
      await page.waitForTimeout(300);
    }
    const list = page.getByRole("list", { name: "배치제한영역 목록" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect.poll(async () => (await restricted()).length).toBe(2);
    const second = (await restricted())[1];

    await list.getByRole("button", { name: "배치제한영역 1 삭제" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect.poll(async () => (await restricted()).length).toBe(1);
    expect((await restricted())[0]).toEqual(second); // 남은 것은 두 번째 영역

    await page.getByRole("button", { name: "배치제한영역 편집" }).click();
    await expect(page.getByRole("button", { name: "편집 끝" })).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(page);
    // 남은 영역(cx+60~cx+120)의 안쪽을 잡아 오른쪽 아래로 40px 끈다
    await page.mouse.move(box.x + cx + 90, box.y + cy);
    await page.mouse.down();
    await page.mouse.move(box.x + cx + 110, box.y + cy + 20, { steps: 5 });
    await page.mouse.move(box.x + cx + 130, box.y + cy + 40, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await restricted())[0][0][0]).toBeGreaterThan(second[0][0] + 1); // 동쪽(+x)으로 옮겨짐
    const moved = (await restricted())[0];
    expect(moved[0][1]).toBeLessThan(second[0][1] - 1); // 남쪽(-y)으로 옮겨짐
    expect(moved).toHaveLength(second.length);
    await page.getByRole("button", { name: "편집 끝" }).click();
    await expect(page.getByRole("button", { name: "배치제한영역 편집" })).toBeVisible();
  });
});
