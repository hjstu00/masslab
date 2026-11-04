import fs from "node:fs";
import path from "node:path";
import { admin, calculate, expect, expectNoA11yViolations, login, newProjectWithSite, ROOT, state, test } from "./helpers";

// 웹 서버가 디자인키트를 읽고 쓰는 소스 폴더(실행기가 MASSLAB_SOURCE 로 넘긴다)
const KIT_DIR = path.join(process.env.MASSLAB_SOURCE ?? ROOT, "designkit");

test.describe("F28 M2-33: 디자인키트", () => {
  test("F28-H1 디자인키트 동평면을 고르면 외곽선·세대수·세대 구성이 들어가고, 그 평면으로 놓은 안이 결과에 나온다", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, state().users[0]);
    await page.goto("/files");
    await page.getByRole("tab", { name: "디자인키트" }).click();
    await expect(page.getByText(/사용 중: designkit_\d+.*\.json · 동평면 \d+개/)).toBeVisible();
    await expect(page.getByRole("list", { name: "디자인키트 동평면" }).getByText("84_3-59_4")).toBeVisible();
    await expectNoA11yViolations(page);
    // 환경설정(헤더 톱니)에도 같은 디자인키트 항목이 있다
    await page.getByRole("link", { name: "환경설정" }).click();
    await expect(page.getByRole("heading", { name: "디자인키트" })).toBeVisible();
    await expect(page.getByText(/사용 중: designkit_\d+.*\.json/)).toBeVisible();
    await expect(page.getByLabel("디자인키트 업데이트")).toBeAttached();
    await expectNoA11yViolations(page);

    const id = await newProjectWithSite(page);
    await page.getByRole("tab", { name: "동타입" }).click();
    await page.getByLabel("디자인키트 동평면").selectOption({ label: "84_3-59_4 · 7세대" });
    await expect(page.getByText(/디자인키트 ‘84_3-59_4’: .*층당 7세대\. 세대타입을 84㎡ 42\.86%, 59㎡ 57\.14%로 바꿨습니다/)).toBeVisible();
    await expect(page.getByLabel("나의 동평면 층당 세대수")).toHaveValue("7");
    await expect(page.getByText("자동 저장됨")).toBeVisible();
    const plan = async () => (await admin(`/rest/v1/design_settings?select=custom_plan&project_id=eq.${id}`)).body[0]?.custom_plan?.[0];
    await expect.poll(async () => (await plan())?.name).toBe("84_3-59_4");
    const mix = async () => (await admin(`/rest/v1/unit_mixes?select=area_m2,ratio&project_id=eq.${id}&order=area_m2`)).body;
    await expect.poll(async () => (await mix()).map((m: { area_m2: number; ratio: number }) => [Number(m.area_m2), Number(m.ratio)])).toEqual([[59, 57.14], [84, 42.86]]);
    const xs = ((await plan()).coords as [number, number][]).map((p) => p[0]), ys = ((await plan()).coords as [number, number][]).map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(Math.max(...ys) - Math.min(...ys)); // 장축 = x

    await calculate(page);
    await page.waitForURL(new RegExp(`/projects/${id}$`));
    await expect(page.getByRole("heading", { name: /배치안 \d+개/ })).toBeVisible({ timeout: 120_000 });
    const rows = (await admin(`/rest/v1/results?select=shape,metrics,runs!inner(project_id)&runs.project_id=eq.${id}`)).body;
    expect(rows.some((x: { shape: string; metrics: { units_per_floor: number } }) => x.shape === "custom" && x.metrics.units_per_floor === 7)).toBe(true);
  });

  test("F28-N1 로그인 없이는 401, 키트가 아닌 파일은 바꾸지 않고, 올바른 키트는 날짜 이름으로 저장된다", async ({ page, request }) => {
    expect((await request.get("/api/designkit")).status()).toBe(401);
    expect((await request.post("/api/designkit", { data: {} })).status()).toBe(401);
    await login(page, state().users[0]);
    const before = fs.readdirSync(KIT_DIR).sort();
    const bad = await page.request.post("/api/designkit", { data: Buffer.from("not json"), headers: { "content-type": "application/json" } });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error).toBe("JSON 파일이 아닙니다.");
    expect((await page.request.post("/api/designkit", { data: { format: "other", prototypes: [] } })).status()).toBe(400);
    expect(fs.readdirSync(KIT_DIR).sort()).toEqual(before);

    await page.goto("/files");
    await page.getByRole("tab", { name: "디자인키트" }).click();
    await page.getByLabel("디자인키트 업데이트").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"format":"we099-design-kit/1","prototypes":[]}') });
    await expect(page.getByText("디자인키트를 바꾸지 못했습니다")).toBeVisible();
    await expect(page.getByText(/쓸 수 있는 동평면이 없습니다/)).toBeVisible();

    const current = (await (await page.request.get("/api/designkit")).json()).file as string;
    let made: string | undefined;
    try {
      await page.getByLabel("디자인키트 업데이트").setInputFiles(path.join(KIT_DIR, current));
      await expect(page.getByText("디자인키트를 바꿨습니다")).toBeVisible();
      made = fs.readdirSync(KIT_DIR).find((n) => !before.includes(n));
      expect(made).toMatch(/^designkit_\d{8}(_\d{4})?\.json$/);
      await expect(page.getByText(`사용 중: ${made}`)).toBeVisible();
      expect(fs.readFileSync(path.join(KIT_DIR, made!), "utf8")).toBe(fs.readFileSync(path.join(KIT_DIR, current), "utf8"));
    } finally {
      if (made) fs.rmSync(path.join(KIT_DIR, made)); // 시험으로 만든 키트는 지운다(원래 키트가 다시 최신)
    }
  });
});
