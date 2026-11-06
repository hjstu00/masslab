// 다시 따라 하기(M2-44): `node scripts/runtime.mjs replay-ui <세션>` 이 로그에서 뽑은 조작(MASSLAB_REPLAY 파일)을
// 테스트 계정으로 차례로 다시 한다. 평소 전체 테스트에서는 건너뛴다.
// 한계: 파일 올리기(DXF 등)는 다시 못 한다, 더블클릭·끌기·3D 시점은 남기지 않는다, 확인 창은 모두 '확인'으로 넘긴다.
import fs from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { cloneProject, expect, login, state, test } from "./helpers";

type Step = { name: string; data: Record<string, unknown>; gap: number };
const FILE = process.env.MASSLAB_REPLAY;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
test.skip(!FILE, "replay-ui 로만 실행한다");

const visible = (l: Locator) => l.filter({ visible: true }).first();
// 로그의 이름표(label): data-log → aria-label → <label> 글 → 보이는 글 → name → id 순이었다. 60자에서 잘렸으면 앞부분만 맞춘다
function target(page: Page, tag: string, name: string) {
  const exact = name.length < 60;
  const roles = ["button", "tab", "menuitem", "option", "link", "checkbox", "radio", "switch"] as const;
  let l = page.locator(`[data-log="${name.replace(/"/g, '\\"')}"]`);
  for (const r of tag === "a" ? (["link", ...roles] as const) : roles) l = l.or(page.getByRole(r, { name, exact }));
  return visible(l.or(page.getByLabel(name, { exact })).or(page.getByText(name, { exact })));
}
const field = (page: Page, name: string) => visible(page.getByLabel(name, { exact: true }).or(page.locator(`[name="${name.replace(/"/g, '\\"')}"]`)));

test("다시 따라 하기", async ({ page }) => {
  const { steps } = JSON.parse(fs.readFileSync(FILE!, "utf8")) as { steps: Step[] };
  test.setTimeout(60_000 + steps.length * 20_000);
  page.on("dialog", (d) => d.accept());
  const u = state().users[0];
  const ids = new Map<string, string>(); // 원래 프로젝트 id → 복사본 id
  const failed: string[] = [];
  let view: Record<string, unknown> | undefined; // 마지막 지도 보기

  const first = steps[0];
  if (first.data.w && first.data.h) await page.setViewportSize({ width: Number(first.data.w), height: Number(first.data.h) });
  await login(page, u);
  let path = String(first.data.path ?? "/");
  for (const orig of new Set(path.match(UUID) ?? [])) ids.set(orig, await cloneProject(orig, u.id));
  for (const [a, b] of ids) path = path.replaceAll(a, b);
  await page.goto(path);

  for (const [i, s] of steps.slice(1).entries()) {
    await page.waitForTimeout(Math.min(Math.max(s.gap, 300), 3000)); // 원래 간격(0.3~3초). 지도는 250ms 안의 두 번째 클릭을 더블클릭으로 본다
    const what = `${i + 2}. ${s.name} ${JSON.stringify(s.data)}`;
    try {
      await test.step(what.slice(0, 120), async () => {
        const d = s.data;
        if (s.name === "view.enter") return; // 이동은 앞 조작(클릭)이 만든다
        if (s.name === "map.view") { view = d; return; }
        if (s.name === "map.click") {
          const map = page.getByRole("application", { name: String(d.map), exact: true });
          await expect.poll(() => map.evaluate((el) => !!(el as unknown as { __ml?: unknown }).__ml), { timeout: 10_000 }).toBe(true);
          if (view) await map.evaluate((el, v) => (el as unknown as { __ml: { view: (a: number, b: number, z: number) => void } }).__ml.view(v.lon, v.lat, v.zoom),
            { lon: Number(view.lon), lat: Number(view.lat), zoom: Number(view.zoom) });
          await page.waitForTimeout(300);
          const [x, y] = await map.evaluate((el, p) => (el as unknown as { __ml: { pixel: (a: number, b: number) => number[] } }).__ml.pixel(p[0], p[1]), [Number(d.lon), Number(d.lat)]);
          const box = (await map.boundingBox())!;
          if (x < 0 || y < 0 || x > box.width || y > box.height) throw new Error("클릭 위치가 지도 밖");
          await page.mouse.click(box.x + x, box.y + y);
          return;
        }
        if (s.name.startsWith("canvas:")) { // 지도는 map.click 이 맡는다. 3D 등은 그림 안의 같은 비율 위치
          const host = s.name.slice(7);
          if (/지도/.test(host)) return;
          const c = visible(page.locator(`[aria-label="${host}"] canvas, [data-log="${host}"] canvas`));
          const box = (await c.boundingBox())!;
          await page.mouse.click(box.x + (Number(d.x) / Number(d.w)) * box.width, box.y + (Number(d.y) / Number(d.h)) * box.height);
          return;
        }
        if (s.name.startsWith("click:")) return target(page, String(d.tag), s.name.slice(6)).click({ timeout: 10_000 });
        if (s.name.startsWith("change:")) {
          const el = field(page, s.name.slice(7));
          const kind = await el.evaluate((e) => `${e.tagName}:${(e as HTMLInputElement).type}`, undefined, { timeout: 10_000 });
          if (kind === "INPUT:file") throw new Error("파일 올리기는 다시 할 수 없음");
          if (typeof d.value === "boolean") return el.setChecked(d.value);
          if (kind.startsWith("SELECT")) return void (await el.selectOption(String(d.value)));
          return el.fill(String(d.value));
        }
        if (s.name.startsWith("submit:")) return; // 제출 버튼 클릭이 따로 남는다
        throw new Error("모르는 조작");
      });
    } catch (e) {
      failed.push(`${what.slice(0, 160)} → ${(e as Error).message.split("\n")[0]}`);
    }
  }
  await page.waitForTimeout(3000); // 마지막 조작의 결과가 화면에 뜰 시간
  const sid = await page.evaluate(() => sessionStorage.getItem("ml-sid"));
  fs.writeFileSync(FILE!.replace(/\.json$/, ".out.json"), JSON.stringify({ sid, failed, cloned: Object.fromEntries(ids) }));
  for (const f of failed) console.log(`[못 한 조작] ${f}`);
});
