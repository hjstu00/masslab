import { expect, login, state, test } from "./helpers";

// @supabase/ssr 쿠키: 'base64-' + base64url(세션 JSON), 길면 이름.0, 이름.1 … 로 나뉜다(한 조각 3180자)
const CHUNK = 3180;

test.describe("F32 M2-39: /api 는 미들웨어 없이 라우트가 세션을 확인·갱신한다", () => {
  test("F32-H1 만료된 세션으로 API 를 부르면 라우트가 갱신해 200 을 주고 새 쿠키를 내려준다", async ({ page, context }) => {
    await login(page, state().users[0]);
    const all = (await context.cookies()).filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name));
    expect(all.length, "로그인 쿠키").toBeGreaterThan(0);
    const base = all[0].name.replace(/\.\d+$/, "");
    const raw = all.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })).map((c) => c.value).join("");
    const session = JSON.parse(Buffer.from(raw.replace(/^base64-/, ""), "base64url").toString("utf8"));
    session.expires_at = Math.floor(Date.now() / 1000) - 60; // 1분 전에 만료된 것으로
    const value = "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url");
    await context.clearCookies({ name: new RegExp(`^${base}`) });
    const parts = value.length <= CHUNK ? [[base, value]] : Array.from({ length: Math.ceil(value.length / CHUNK) }, (_, i) => [`${base}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK)]);
    await context.addCookies(parts.map(([name, v]) => ({ name, value: v, domain: all[0].domain, path: "/", httpOnly: all[0].httpOnly, sameSite: all[0].sameSite })));

    const r = await page.request.get("/api/geo/parcel-at?lon=126.9779&lat=37.5663");
    expect(r.status(), await r.text()).toBe(200);
    const set = r.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie" && h.value.startsWith(base));
    expect(set.length, "라우트가 갱신한 세션 쿠키를 내려준다").toBeGreaterThan(0);
    // 갱신된 쿠키로 다음 요청도 된다
    expect((await page.request.get("/api/geo/parcel-at?lon=126.9779&lat=37.5663")).status()).toBe(200);
  });
});
