import { appendEvents, type LogEvent } from "@/lib/eventlog";

export const runtime = "nodejs";

const KINDS = new Set(["view", "action", "op", "outcome", "error"]);
const str = (v: unknown, n: number) => (typeof v === "string" && v ? v.slice(0, n) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

// 브라우저 이벤트(src ui·db)를 받아 로그 파일에 덧붙인다. 이 PC 에서 온 요청만, 64KB·200개까지.
// 미들웨어(Supabase 세션 확인)를 거치지 않는다: 2초마다 오는 요청이라 외부 호출을 만들지 않게.
export async function POST(req: Request) {
  // auto-login 과 같이 Host 헤더로 본다(req.url 의 호스트는 브라우저 주소와 다를 수 있다). 다른 사이트가 보낸 요청(Origin 이 다름)도 막는다
  const host = req.headers.get("host") ?? "", origin = req.headers.get("origin");
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) || (origin && origin.replace(/^https?:\/\//, "") !== host)) return new Response(null, { status: 403 });
  const text = await req.text();
  if (text.length > 65_536) return new Response(null, { status: 413 });
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  if (!Array.isArray(raw)) return new Response(null, { status: 400 });
  const events: LogEvent[] = [];
  for (const e of raw.slice(0, 200) as Record<string, unknown>[]) {
    if (!e || typeof e !== "object" || !KINDS.has(e.kind as string) || !str(e.name, 80)) continue;
    const data = e.data && typeof e.data === "object" && !Array.isArray(e.data) ? (e.data as Record<string, unknown>) : undefined;
    events.push({
      ts: num(e.ts), src: e.src === "db" ? "db" : "ui", kind: e.kind as LogEvent["kind"], name: str(e.name, 80)!,
      sid: str(e.sid, 40), seq: num(e.seq), project: str(e.project, 40), run: str(e.run, 40), dur_ms: num(e.dur_ms),
      ok: typeof e.ok === "boolean" ? e.ok : undefined,
      data: data && JSON.stringify(data).length <= 4000 ? data : data && { truncated: true },
    });
  }
  appendEvents(events);
  return new Response(null, { status: 204 });
}
