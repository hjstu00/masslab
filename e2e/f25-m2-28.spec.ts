import fs from "node:fs";
import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

type Pt = [number, number];
const lw = (r: Pt[]) => ["0", "LWPOLYLINE", "8", "A", "90", String(r.length), "70", "1", ...r.flatMap(([x, y]) => ["10", x.toFixed(2), "20", y.toFixed(2)])];
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

test.describe("F25 M2-28: CAD 자료함(파일 관리)", () => {
  test("F25-H1 불러온 동평면이 자료함에 남고, 이름 수정·내려받기·다른 프로젝트에서 다시 쓰기·삭제가 된다", async ({ page }) => {
    await login(page, state().users[0]);
    const tag = `plan-${Date.now()}`; // 같은 계정으로 다른 테스트도 동평면을 저장하므로 이름으로 구분한다
    const dxf = ["0", "SECTION", "2", "ENTITIES", ...lw(rect(0, 0, 42, 14)), ...[0, 1, 2].flatMap((i) => lw(rect(1 + i * 14, 1, 13 + i * 14, 13))),
      "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
    await newProjectWithSite(page);
    await page.getByRole("tab", { name: "동타입" }).click();
    await page.getByLabel("동평면 DXF 불러오기").setInputFiles({ name: `${tag}.dxf`, mimeType: "application/dxf", buffer: Buffer.from(dxf) });
    await expect(page.getByLabel("나의 동평면 층당 세대수")).toHaveValue("3");
    const file = async () => (await admin(`/rest/v1/cad_files?select=id,kind,name,data&name=like.${tag}*`)).body as { id: string; kind: string; name: string; data: { unitsPerFloor: number } }[];
    await expect.poll(async () => (await file()).length).toBe(1);
    expect((await file())[0]).toMatchObject({ kind: "unit_plan", name: tag, data: { unitsPerFloor: 3 } });

    // 파일 화면: 이름 수정·내려받기
    await page.goto("/files");
    await page.getByRole("tab", { name: "나의 동평면" }).click();
    const list = page.getByRole("list", { name: "나의 동평면" });
    await list.getByRole("button", { name: `${tag} 이름 수정` }).click();
    await page.getByLabel(`${tag} 새 이름`).fill(`${tag} 3세대`);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await file())[0]?.name).toBe(`${tag} 3세대`);
    const [dl] = await Promise.all([page.waitForEvent("download"), list.getByRole("button", { name: `${tag} 3세대 내려받기` }).click()]);
    const txt = fs.readFileSync((await dl.path())!, "utf8");
    expect(txt).toContain("MASSLAB_PLAN");
    expect(txt).toContain("UNITS 3"); // 다시 불러올 수 있는 내용
    await expectNoA11yViolations(page);

    // 다른 프로젝트에서 자료함으로 다시 쓴다
    const id2 = await newProjectWithSite(page);
    await page.getByRole("tab", { name: "동타입" }).click();
    const pick = page.getByLabel("자료함의 나의 동평면");
    const value = await pick.locator("option", { hasText: `${tag} 3세대` }).getAttribute("value");
    await pick.selectOption(value!);
    await expect(page.getByLabel("나의 동평면 층당 세대수")).toHaveValue("3");
    await expect.poll(async () => (await admin(`/rest/v1/design_settings?select=custom_plan&project_id=eq.${id2}`)).body[0]?.custom_plan?.[0]?.name).toBe(`${tag} 3세대`);

    // 삭제(확인 창)
    await page.goto("/files");
    await page.getByRole("tab", { name: "나의 동평면" }).click();
    await page.getByRole("list", { name: "나의 동평면" }).getByRole("button", { name: `${tag} 3세대 삭제` }).click();
    await page.getByRole("dialog", { name: "파일 삭제" }).getByRole("button", { name: "삭제" }).click();
    await expect.poll(async () => (await file()).length).toBe(0);
  });
});
