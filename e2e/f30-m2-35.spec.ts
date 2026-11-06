import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { calculate, env, expect, login, newProjectWithSite, state, test } from "./helpers";

type Ev = { ts: string; src: string; kind: string; name: string; sid?: string; project?: string; ok?: boolean; data?: Record<string, unknown> };
const file = () => path.join(process.env.MASSLAB_LOG_DIR!, `${new Date().toLocaleDateString("sv")}_${os.hostname()}.jsonl`);
const read = (): string => (fs.existsSync(file()) ? fs.readFileSync(file(), "utf8") : "");
const events = (): Ev[] => read().split("\n").filter(Boolean).map((l) => JSON.parse(l));

test.describe("F30 이벤트 로그 (M2-35)", () => {
  test("F30-H1 필지 선택 → 계산 → 결과가 같은 세션·프로젝트로 시간 순서대로 남는다", async ({ page }) => {
    test.skip(!process.env.MASSLAB_LOG_DIR, "실행기(runtime.mjs test)로 돌릴 때만 로그 폴더가 정해진다");
    const [a] = state().users;
    await login(page, a);
    const id = await newProjectWithSite(page);
    await calculate(page);
    await expect(page.getByRole("heading", { name: "배치안 10개" })).toBeVisible({ timeout: 60_000 });
    const sid = await page.evaluate(() => sessionStorage.getItem("ml-sid"));
    expect(sid, "자동 테스트 세션은 test- 로 시작").toMatch(/^test-/);

    // 화면 이벤트는 2초마다 모아 보내므로 결과 이벤트가 파일에 들어올 때까지 기다린다
    await expect.poll(() => events().some((e) => e.sid === sid && e.name === "results"), { timeout: 15_000 }).toBe(true);
    const mine = events().filter((e) => e.sid === sid || (e.src === "worker" && e.project === id));
    const find = (label: string, f: (e: Ev) => boolean) => {
      const e = mine.find(f);
      expect(e, `${label} 이벤트가 없음`).toBeTruthy();
      return e!;
    };
    const steps = [
      find("화면 이동", (e) => e.name === "view.enter" && String(e.data?.path).endsWith("/setup")),
      find("지도 클릭", (e) => e.kind === "action" && e.name.startsWith("canvas:")),
      find("필지 API", (e) => e.src === "api" && e.name === "geo/parcel-at" && e.ok === true),
      find("대지 저장", (e) => e.src === "db" && e.name === "db.upsert" && e.data?.table === "sites" && e.project === id),
      find("계산 요청", (e) => e.src === "db" && e.name === "db.insert" && e.data?.table === "runs" && e.project === id),
      find("워커 완료", (e) => e.src === "worker" && e.name === "run.finish" && (e.data?.status as string) === "done"),
      find("결과 표시", (e) => e.kind === "outcome" && e.name === "results" && /^10개 · 1안 \d+세대/.test(String(e.data?.text))),
    ];
    const ts = steps.map((e) => e.ts);
    expect(ts, "시간 순서").toEqual([...ts].sort()); // 같은 PC·같은 시간대 표기라 글자 순서 = 시간 순서
    const site = steps[3].data?.fields as Record<string, unknown>;
    expect(site.address).toContain("태평로1가 31");
    expect(site.ring, "목록은 개수로만").toMatch(/^\[\d+\]$/);

    // 비밀값이 남지 않는다
    const text = read();
    expect(text).not.toContain(a.password);
    expect(text).not.toContain(env().SUPABASE_SERVICE_ROLE_KEY);
  });

  test("F30-N1 /api/log 는 다른 사이트에서 온 요청과 너무 큰 요청을 받지 않는다", async ({ request }) => {
    const one = JSON.stringify([{ kind: "op", name: "x" }]);
    expect((await request.post("/api/log", { data: one, headers: { "content-type": "application/json", origin: "https://evil.example" } })).status()).toBe(403);
    expect((await request.post("/api/log", { data: "x".repeat(70_000), headers: { "content-type": "application/json" } })).status()).toBe(413);
    expect((await request.post("/api/log", { data: "{", headers: { "content-type": "application/json" } })).status()).toBe(400);
    expect((await request.post("/api/log", { data: one, headers: { "content-type": "application/json" } })).status()).toBe(204);
  });
});
