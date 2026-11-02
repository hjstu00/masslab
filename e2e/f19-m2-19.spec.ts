import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F19 M2-19: 인접공지영역", () => {
  test("F19-H1 공지를 그리면 목록·계산 입력에 들어가고, 지우면 빠진다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    const map = page.getByRole("application", { name: /지도/ });
    const box = (await map.boundingBox())!;
    const [cx, cy] = [box.width / 2, box.height / 2];
    await page.getByRole("button", { name: "인접공지영역 그리기" }).click();
    await expect(page.getByText(/인접공지영역\(대지에 붙은 공원·광장 등\)의 꼭짓점을/)).toBeVisible();
    for (const [x, y] of [[cx - 150, cy - 260], [cx + 150, cy - 260], [cx + 150, cy - 200]] as const) { await map.click({ position: { x, y } }); await page.waitForTimeout(300); }
    await map.dblclick({ position: { x: cx - 150, y: cy - 200 } });
    const list = page.getByRole("list", { name: "인접공지영역 목록" });
    await expect(list.getByText(/^인접공지영역 1/)).toBeVisible();
    const open = async () => (await admin(`/rest/v1/sites?select=open_spaces&project_id=eq.${id}`)).body[0].open_spaces as unknown[];
    await expect.poll(async () => (await open()).length).toBe(1);
    await expectNoA11yViolations(page);

    // 영역 편집: 공지 안쪽을 끌어 옮긴다(M2-21)
    const before = (await open())[0] as [number, number][];
    await page.getByRole("button", { name: "영역 편집" }).click();
    await page.mouse.move(box.x + cx, box.y + cy - 230);
    await page.mouse.down();
    await page.mouse.move(box.x + cx + 20, box.y + cy - 230, { steps: 5 });
    await page.mouse.move(box.x + cx + 40, box.y + cy - 230, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => ((await open())[0] as [number, number][])[0][0]).toBeGreaterThan(before[0][0] + 1);
    expect((await open())[0]).toHaveLength(before.length);
    await page.getByRole("button", { name: "편집 끝" }).click();

    await page.getByRole("button", { name: "배치안 계산" }).click();
    await expect(page.getByRole("dialog", { name: "설정 확인" }).getByText("1곳", { exact: true }).last()).toBeVisible();
    await page.getByRole("dialog", { name: "설정 확인" }).getByRole("button", { name: "취소" }).click();
    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    const run = (await admin(`/rest/v1/runs?select=settings_snapshot&project_id=eq.${id}`)).body[0];
    expect(run.settings_snapshot.openSpaces).toHaveLength(1);
    // 입력개요 그림에 초록 공지가 그려지고, 범례로 끌 수 있다(M2-21)
    const fig = page.locator("figure").filter({ has: page.getByRole("img", { name: /입력개요/ }) });
    const green = fig.locator('polygon[fill="var(--ml-success)"]');
    await expect(green).toHaveCount(1);
    await fig.getByRole("checkbox", { name: "인접공지영역" }).uncheck();
    await expect(green).toHaveCount(0);

    await page.goto(`/projects/${id}/setup`);
    await page.getByRole("button", { name: "인접공지영역 1 삭제" }).click();
    await expect.poll(async () => (await open()).length).toBe(0);
  });
});
