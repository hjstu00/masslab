import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F17 M2-17: 지도에서 거리·면적 재기", () => {
  test("F17-H1 거리와 면적을 재고, 재는 동안에는 필지가 바뀌지 않는다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.waitForTimeout(1500); // 필지에 맞춰 지도가 움직이는 것이 끝날 때까지
    const map = page.getByRole("application", { name: /지도/ });
    const box = (await map.boundingBox())!;
    const [cx, cy] = [box.width / 2, box.height / 2];
    const status = page.getByRole("status").filter({ hasText: /거리|면적|점을 차례로/ });
    const num = async (re: RegExp) => Number((await status.textContent())!.match(re)![1].replace(/,/g, ""));
    const shape = async (pts: (readonly [number, number])[]) => {
      for (const [x, y] of pts.slice(0, -1)) { await map.click({ position: { x, y } }); await page.waitForTimeout(300); }
      const [x, y] = pts.at(-1)!;
      await map.dblclick({ position: { x, y } });
    };
    const leg = async () => {
      await shape([[cx - 100, cy - 100], [cx + 100, cy - 100]]);
      await expect(status).toHaveText(/^거리 [\d,.]+ m$/);
      return num(/거리 ([\d,.]+) m/);
    };

    await page.getByRole("button", { name: "거리 재기" }).click();
    await expect(status).toHaveText("점을 차례로 찍고, 마지막 점에서 더블클릭해 끝내세요.");
    const len = await leg();
    expect(len).toBeGreaterThan(5);
    expect(len).toBeLessThan(2000);

    await page.getByRole("button", { name: "면적 재기" }).click();
    await shape([[cx - 100, cy - 100], [cx + 100, cy - 100], [cx + 100, cy + 100]]);
    await expect(status).toHaveText(/^면적 [\d,.]+ ㎡$/);
    const area = await num(/면적 ([\d,.]+) ㎡/);
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "거리 재기" }).click();
    expect(await leg()).toBe(len); // 그사이 지도 축척이 그대로다
    // 직각삼각형: 두 변이 앞에서 잰 거리와 같으므로 넓이 ≈ 거리² / 2
    expect(Math.abs(area - (len * len) / 2) / area).toBeLessThan(0.02);

    await page.getByRole("button", { name: "거리 재기" }).click();
    await expect(status).toHaveCount(0);
    expect((await admin(`/rest/v1/sites?select=address&project_id=eq.${id}`)).body[0].address).toBe("서울특별시 중구 태평로1가 31");
  });
});
