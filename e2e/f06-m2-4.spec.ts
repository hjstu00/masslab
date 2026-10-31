import fs from "node:fs";
import { expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F06 M2-4: 입력개요·DXF·3D 동기화", () => {
  test("F06-H1 입력개요 범례, 배치도 DXF, 3D 시점 동기화·방위표·이미지 저장", async ({ page, context }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByText(/인접도로 직접설정/).click();
    await page.getByLabel(/^변 1 · /).fill("8");
    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("img", { name: "입력개요: 대지·인접도로·배치제한영역" })).toBeVisible();
    for (const t of ["대지영역", "인접도로", "배치제한영역"]) await expect(page.locator("figcaption").getByText(t)).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole("link", { name: "1안" }).click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "배치도 DXF" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^MASSLAB_\d+_1안_배치도\.dxf$/);
    const text = fs.readFileSync((await dl.path())!, "utf8");
    expect(text).toContain("MASSLAB_BUILDING");
    expect(text).toContain("ROAD 8m");
    expect(text.trimEnd().endsWith("EOF")).toBe(true);

    const v = await context.newPage();
    await v.goto(`/viewer/${id}?r=1,2`);
    await expect(v.locator("canvas")).toHaveCount(2);
    const arrows = v.locator("section [aria-hidden] > div");
    await expect(arrows).toHaveCount(2);
    const before = await arrows.nth(1).getAttribute("style");
    const c = (await v.locator("canvas").first().boundingBox())!;
    await v.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await v.mouse.down();
    await v.mouse.move(c.x + c.width / 2 + 150, c.y + c.height / 2, { steps: 10 });
    await v.mouse.up();
    // 첫 화면을 돌리면 둘째 화면도 같이 돌아 방위표가 같은 각도가 된다
    await expect.poll(async () => arrows.nth(1).getAttribute("style")).not.toBe(before);
    expect(await arrows.nth(0).getAttribute("style")).toBe(await arrows.nth(1).getAttribute("style"));
    const [img] = await Promise.all([v.waitForEvent("download"), v.getByRole("button", { name: /1안 이미지 저장/ }).click()]);
    expect(img.suggestedFilename()).toMatch(/_1안\.png$/);
  });
});
