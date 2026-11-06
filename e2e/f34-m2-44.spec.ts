import fs from "node:fs";
import path from "node:path";
import { admin, cloneProject, expect, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F34 M2-44: 다시 따라 하기 준비", () => {
  test("F34-H1 지도 클릭은 경위도로 남고, 남의 프로젝트를 테스트 계정으로 복사하면 같은 대지가 보인다", async ({ page, browser }) => {
    const [u0, u1] = state().users;
    await login(page, u0);
    const id = await newProjectWithSite(page);

    // 지도 클릭·보기가 경위도로 기록된다(서울시청 근처). 실행기가 MASSLAB_LOG_DIR 를 넘길 때만 로그를 쓴다
    const dir = process.env.MASSLAB_LOG_DIR;
    if (dir) {
      await page.evaluate(() => (window as unknown as { __mlFlush: () => unknown }).__mlFlush());
      const sid = await page.evaluate(() => sessionStorage.getItem("ml-sid"));
      const mine = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n"))
        .filter((l) => l.includes(`"${sid}"`)).map((l) => JSON.parse(l));
      const click = mine.find((e) => e.name === "map.click"), view = mine.find((e) => e.name === "map.view");
      expect(click?.data.lat).toBeCloseTo(37.566, 2);
      expect(click?.data.lon).toBeCloseTo(126.978, 2);
      expect(view?.data.zoom).toBeGreaterThan(10);
    }

    const copy = await cloneProject(id, u1.id);
    expect(copy).not.toBe(id);
    expect((await admin(`/rest/v1/projects?select=user_id&id=eq.${id}`)).body[0].user_id).toBe(u0.id); // 원래 것은 그대로
    const other = await (await browser.newContext()).newPage();
    await login(other, u1);
    await other.goto(`/projects/${copy}/setup`);
    await expect(other.getByText("서울특별시 중구 태평로1가 31")).toBeVisible();
    await other.context().close();
  });
});
