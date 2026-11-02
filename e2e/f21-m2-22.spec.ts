import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F21 M2-22: 프로젝트 정보", () => {
  test("F21-H1 발주처·설계단계 등을 저장하고, 다시 열면 보이며, 복사본에도 따라간다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    await page.goto(`/projects/${id}`);
    await page.getByText("프로젝트 정보", { exact: true }).click();
    await page.getByLabel("발주처").fill("시험 발주처");
    await page.getByLabel("작성자연락처").fill("010-0000-0000");
    await page.getByLabel("건축설계단계").selectOption("계획설계");
    await page.getByLabel("발주처").focus();
    await page.getByLabel("시공사").focus(); // 칸을 벗어나면 저장
    const info = async () => (await admin(`/rest/v1/projects?select=info&id=eq.${id}`)).body[0].info;
    await expect.poll(info).toEqual({ client: "시험 발주처", authorPhone: "010-0000-0000", stage: "계획설계" });
    await expectNoA11yViolations(page);

    await page.reload();
    await expect(page.getByLabel("발주처")).toHaveValue("시험 발주처"); // 값이 있으면 펼친 채로 연다
    await expect(page.getByLabel("건축설계단계")).toHaveValue("계획설계");

    await page.getByRole("button", { name: "복사" }).click();
    await page.waitForURL(/\/projects\/[^/]+\/setup$/);
    const copy = page.url().split("/projects/")[1].split("/")[0];
    expect((await admin(`/rest/v1/projects?select=info&id=eq.${copy}`)).body[0].info.client).toBe("시험 발주처");
  });
});
