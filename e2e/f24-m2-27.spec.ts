import { admin, expect, expectNoA11yViolations, login, newProjectWithSite, state, test } from "./helpers";

test.describe("F24 M2-27: 프로젝트 목록 보기 전환", () => {
  test("F24-H1 카드 보기로 바꾸면 카드로 보이고, 다시 열어도 카드 보기다", async ({ page }) => {
    await login(page, state().users[0]);
    const id = await newProjectWithSite(page);
    // 같은 계정으로 다른 테스트도 '태평로1가 31' 프로젝트를 만들므로 번호로 고른다
    // 대지 저장 뒤 이름(주소)을 따로 저장하므로, 그게 끝나기 전에 목록으로 가면 '새 프로젝트'로 남는다
    await expect.poll(async () => (await admin(`/rest/v1/projects?select=name&id=eq.${id}`)).body[0].name).toContain("태평로1가 31");
    const no = (await admin(`/rest/v1/projects?select=no&id=eq.${id}`)).body[0].no;
    await page.goto("/projects");
    await expect(page.getByRole("table", { name: "프로젝트 목록" })).toBeVisible();
    await page.getByRole("button", { name: "카드" }).click();
    await expect(page.getByRole("button", { name: "카드" })).toHaveAttribute("aria-pressed", "true");
    const cards = page.getByRole("list", { name: "프로젝트 카드" });
    const card = cards.getByRole("link").filter({ hasText: new RegExp(`#${no}(?!\\d)`) }).filter({ hasText: "태평로1가 31" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("img", { name: /배치 그림/ })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.reload();
    await expect(page.getByRole("list", { name: "프로젝트 카드" })).toBeVisible(); // 기억한다
    await page.getByRole("tab", { name: "휴지통" }).click();
    await expect(page.getByRole("table", { name: "프로젝트 목록" })).toBeVisible(); // 휴지통은 복원 버튼이 있는 목록으로
    await page.getByRole("tab", { name: "전체" }).click();
    await page.getByRole("list", { name: "프로젝트 카드" }).getByRole("link").filter({ hasText: new RegExp(`#${no}(?!\\d)`) }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${id}(/setup)?$`));
    await page.goto("/projects");

    // 상세 보기(M2-29): 한 줄에 그림 + 주소·용도지역·면적, 다시 열어도 상세
    await page.getByRole("button", { name: "상세" }).click();
    const row = page.getByRole("list", { name: "프로젝트 상세" }).getByRole("link").filter({ hasText: new RegExp(`#${no}(?!\\d)`) });
    await expect(row).toBeVisible();
    await expect(row.getByRole("img", { name: /배치 그림/ })).toBeVisible();
    await expect(row).toContainText("㎡");
    await expect(row).toContainText("배치안 없음");
    await expectNoA11yViolations(page);
    await page.reload();
    await expect(page.getByRole("list", { name: "프로젝트 상세" })).toBeVisible();
    // 보기 버튼이 셋이 되어도 390px 에서 가로로 넘치지 않는다(검색칸이 줄을 바꾼다)
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByRole("button", { name: "목록" }).click(); // 다른 테스트를 위해 목록으로 되돌린다
    await expect(page.getByRole("table", { name: "프로젝트 목록" })).toBeVisible();
  });
});
