import fs from "node:fs";
import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F05 M2-3: 그리기·목록 관리·정렬·비교·보고서", () => {
  test("F05-H1 사업영역과 배치제한영역을 직접 그린다", async ({ page }) => {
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
    await page.getByRole("button", { name: "사업영역 그리기" }).click();
    await polygon([[cx - 150, cy - 120], [cx + 150, cy - 120], [cx + 150, cy + 120], [cx - 150, cy + 120]]);
    await expect(page.getByText("직접 그린 사업영역")).toBeVisible();
    await page.getByRole("button", { name: "배치제한영역 그리기" }).click();
    await polygon([[cx - 140, cy + 20], [cx + 140, cy + 20], [cx + 140, cy + 110], [cx - 140, cy + 110]]);
    await expect(page.getByRole("button", { name: "배치제한영역 지우기 (1)" })).toBeVisible();
    await expect.poll(async () => (await admin(`/rest/v1/sites?select=restricted&project_id=eq.${id}`)).body[0].restricted.length).toBe(1);
    const site = (await admin(`/rest/v1/sites?select=pnus,restricted,local&project_id=eq.${id}`)).body[0];
    expect(site.pnus).toEqual([]);
    expect(site.local).toHaveLength(4);
    expect(site.restricted).toHaveLength(1);
    await expectNoA11yViolations(page);
  });

  test("F05-H2 제목·메모 수정, 즐겨찾기, 복사, 휴지통과 복원", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.goto(`/projects/${id}`);
    await page.getByRole("button", { name: "제목 수정" }).click();
    await page.getByLabel("프로젝트 제목").fill("시청 검토안");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "시청 검토안" })).toBeVisible();
    await page.getByLabel(/메모/).fill("1차 검토");
    await page.getByLabel(/메모/).blur();
    await expect(page.getByText("메모 (5/500)")).toBeVisible();
    await page.getByRole("button", { name: "즐겨찾기" }).click();
    await expect(page.getByRole("button", { name: "즐겨찾기" })).toHaveAttribute("aria-pressed", "true");
    const row = (await admin(`/rest/v1/projects?select=name,memo,favorite&id=eq.${id}`)).body[0];
    expect(row).toEqual({ name: "시청 검토안", memo: "1차 검토", favorite: true });

    await page.getByRole("button", { name: "복사" }).click();
    await page.waitForURL((u) => u.pathname.endsWith("/setup") && !u.pathname.includes(id));
    await expect(page.getByText("서울특별시 중구 태평로1가 31")).toBeVisible();

    await page.goto(`/projects/${id}`);
    await page.getByRole("button", { name: "휴지통으로" }).click();
    await page.waitForURL(/\/projects$/);
    await expect(page.getByText("시청 검토안", { exact: true })).toHaveCount(0);
    await expect(page.getByText("시청 검토안 사본")).toBeVisible();
    await page.getByRole("tab", { name: "휴지통" }).click();
    await expect(page.getByText("시청 검토안", { exact: true })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: /번 복원$/ }).first().click();
    await page.getByRole("tab", { name: "즐겨찾기" }).click();
    await expect(page.getByText("시청 검토안", { exact: true })).toBeVisible();
  });

  test("F05-H3 정렬, 보고서 xlsx, 4개까지 3D 비교", async ({ page, context }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("button", { name: "배치안 계산" }).click();
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 90_000 });

    await page.getByLabel("정렬").selectOption("households");
    const units = (await page.locator("article dd").filter({ hasText: /세대$/ }).allTextContents()).map((t) => Number(t.replace(/\D/g, "")));
    expect(units).toEqual([...units].sort((a, b) => b - a));

    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "건축개요 보고서" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^MASSLAB_\d+_건축개요\.xlsx$/);
    const buf = fs.readFileSync((await dl.path())!);
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    expect(buf.toString("utf8")).toContain("총 주차대수");

    for (const n of [1, 2, 3]) await page.getByLabel(`${n}안 비교에 추가`).check();
    const [viewer] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "선택안 3D" }).click()]);
    await expect(viewer.locator("canvas")).toHaveCount(3);
    await viewer.getByLabel("4안").check();
    await expect(viewer.locator("canvas")).toHaveCount(4);
    await expect(viewer.getByLabel("5안")).toBeDisabled();
  });
});
