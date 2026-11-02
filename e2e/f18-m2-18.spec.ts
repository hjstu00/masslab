import fs from "node:fs";
import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F18 M2-18: 연속지적도 DXF", () => {
  test("F18-H1 대지 둘레 필지 경계·지번을 배치도와 같은 좌표의 DXF 로 받는다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.goto(`/projects/${id}`);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "연속지적도 DXF" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^MASSLAB_\d+_연속지적도\.dxf$/);
    const txt = fs.readFileSync((await dl.path())!, "utf8");
    const lines = txt.split("\r\n");
    const polys = lines.filter((l, i) => l === "POLYLINE" && lines[i + 2] === "MASSLAB_CADASTRAL").length;
    expect(polys).toBeGreaterThan(20); // 시청 둘레 200m
    expect(lines.some((l, i) => l === "31" && lines[i - 1] === "1")).toBe(true); // 태평로1가 31 의 지번
    expect(txt).not.toMatch(/[가-힣]/); // R12 에서 깨지지 않게 영문·숫자만
    const site = (await admin(`/rest/v1/sites?select=local&project_id=eq.${id}`)).body[0].local as [number, number][];
    const at = lines.findIndex((l, i) => l === "POLYLINE" && lines[i + 2] === "MASSLAB_SITE");
    expect(lines.slice(at, at + 20)).toEqual(expect.arrayContaining([site[0][0].toFixed(3), site[0][1].toFixed(3)])); // 배치도 DXF 와 같은 좌표
    await expect(page.getByRole("status").filter({ hasText: /연속지적도 DXF: 대지 둘레 약 200m, \d+필지/ })).toBeVisible();
    await expectNoA11yViolations(page);

    // 같은 지적도를 이미지로(M2-23): PNG, 폭 3000px
    const [png] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "연속지적도 PNG" }).click()]);
    expect(png.suggestedFilename()).toMatch(/^MASSLAB_\d+_연속지적도\.png$/);
    const buf = fs.readFileSync((await png.path())!);
    expect(buf.subarray(1, 4).toString()).toBe("PNG");
    expect(buf.readUInt32BE(16)).toBe(3000);
    await expect(page.getByRole("status").filter({ hasText: /연속지적도 PNG: 대지 둘레 약 200m, \d+필지/ })).toBeVisible();
  });
});
