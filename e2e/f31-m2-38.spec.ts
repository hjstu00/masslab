import { admin, expect, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F31 M2-38: 설정 저장 보호", () => {
  test("F31-H1 저장 전·저장 중에 탭을 닫으면 묻고, 저장이 끝나면 묻지 않는다. 설정은 한 번에 저장된다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.getByRole("tab", { name: "건축개요" }).click();
    await page.getByLabel("최고층수").fill("21");

    // 0.8초 저장 대기 중: 닫으려 하면 브라우저가 묻는다 → '머무르기'
    const ask = page.waitForEvent("dialog");
    await page.close({ runBeforeUnload: true });
    const d = await ask;
    expect(d.type()).toBe("beforeunload");
    await d.dismiss();
    expect(page.isClosed()).toBe(false);

    await expect(page.getByText("자동 저장됨")).toBeVisible();
    const row = async () => (await admin(`/rest/v1/projects?select=design_settings(max_floors),building_types(shape),unit_mixes(ratio)&id=eq.${id}`)).body[0];
    await expect.poll(async () => (await row()).design_settings?.max_floors ?? (await row()).design_settings?.[0]?.max_floors).toBe(21);
    const r = await row();
    expect(r.building_types.length, "동타입이 남아 있다").toBeGreaterThan(0);
    expect(r.unit_mixes.reduce((t: number, m: { ratio: number }) => t + Number(m.ratio), 0)).toBe(100);

    // 저장이 끝난 뒤에는 묻지 않고 닫힌다
    let asked = false;
    page.on("dialog", (x) => { asked = true; void x.accept(); });
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => page.isClosed()).toBe(true);
    expect(asked).toBe(false);
  });
});
