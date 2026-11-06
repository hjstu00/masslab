import { admin, expect, login, newProjectWithSite, state, test } from "./helpers";

// BUG-008: 조건을 바꿔 자동 저장이 예약된 뒤(0.8초) 배치제한영역을 그리면, 자동 저장이 예약 당시의 옛 대지(배치제한영역 없음)로
// 대지 전체를 덮어 그린 영역이 사라졌다. 전체 테스트에서 F05-H1 이 가끔 실패한 원인(2026-11-06 로그로 확인).
// 옛 값으로 덮는 요청(배치제한영역이 빈 대지 쓰기)을 1.5초 늦춰, 고치기 전이면 항상 지도록 만든다.
test("F33-N1 자동 저장이 그사이 그린 배치제한영역을 지우지 않는다 (BUG-008)", async ({ page }) => {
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
  await expect(page.getByText("자동 저장됨").or(page.getByText("조건을 바꾸면 자동으로 저장합니다."))).toBeVisible();

  await page.route("**/rest/v1/sites**", async (route) => {
    const req = route.request();
    if (req.method() !== "GET") {
      const b = req.postDataJSON();
      const row = Array.isArray(b) ? b[0] : b;
      if (Array.isArray(row?.restricted) && row.restricted.length === 0) await new Promise((r) => setTimeout(r, 1500));
    }
    await route.continue();
  });
  await page.getByRole("tab", { name: "건축개요" }).click();
  await page.getByLabel("최고층수").fill("22"); // 0.8초 뒤 자동 저장 예약
  await page.getByRole("button", { name: "배치제한영역 그리기" }).click();
  await polygon([[cx - 140, cy + 20], [cx + 140, cy + 20], [cx + 140, cy + 110], [cx - 140, cy + 110]]);
  await expect(page.getByRole("button", { name: "배치제한영역 지우기 (1)" })).toBeVisible();
  await expect(page.getByText("자동 저장됨")).toBeVisible();
  await page.waitForTimeout(2500); // 늦춘 요청이 있으면 도착할 때까지
  const site = (await admin(`/rest/v1/sites?select=restricted&project_id=eq.${id}`)).body[0];
  expect(site.restricted, "그린 배치제한영역이 남아 있다").toHaveLength(1);
  expect((await admin(`/rest/v1/design_settings?select=max_floors&project_id=eq.${id}`)).body[0].max_floors).toBe(22);
});
