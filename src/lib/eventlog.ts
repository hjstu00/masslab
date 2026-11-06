// 이벤트 로그(서버 전용): engine/eventlog.py 와 같은 파일·형식. MASSLAB_LOG_DIR/YYYY-MM-DD_<기기>.jsonl 에 한 줄씩.
// 실행기(runtime.mjs)가 MASSLAB_LOG_DIR 를 넘긴다. 없으면(npm run dev 만 띄움) 쓰지 않는다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = process.env.MASSLAB_LOG_DIR;
const HOST = os.hostname();

export type LogEvent = {
  ts?: number; src: string; kind: "view" | "action" | "op" | "outcome" | "error"; name: string;
  sid?: string; seq?: number; project?: string; run?: string; dur_ms?: number; ok?: boolean; data?: Record<string, unknown>;
};

/** 2026-11-06T10:31:02.114+09:00 (워커와 같은 현지 시각 표기) */
function isoLocal(d: Date) {
  const off = -d.getTimezoneOffset(), p = (n: number, w = 2) => String(Math.trunc(Math.abs(n))).padStart(w, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
    + `${off >= 0 ? "+" : "-"}${p(off / 60)}:${p(off % 60)}`;
}

export function appendEvents(events: LogEvent[]) {
  if (!DIR || !events.length) return;
  const lines = events.map(({ ts, src, kind, name, ...rest }) => {
    const d = new Date(ts ?? Date.now());
    return JSON.stringify({ ts: isoLocal(d), src, kind, name, pid: process.pid, ...rest }) + "\n";
  });
  const day = new Date(events[0].ts ?? Date.now()).toLocaleDateString("sv");
  // 기록 실패(OneDrive 잠김 등)로 요청을 실패시키지 않는다
  fs.appendFile(path.join(DIR, `${day}_${HOST}.jsonl`), lines.join(""), (e) => e && console.error("[log] 기록 실패:", e.message));
}

const SECRET = /pass|token|secret|apikey|api_key|key$/i;

/** API 라우트를 감싸 경로·상태 코드·걸린 시간·실패 사유를 남긴다. 세션은 브라우저가 붙인 x-ml-sid 헤더. */
export function withLog(name: string, handler: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    const t0 = performance.now();
    const u = new URL(req.url);
    const query = Object.fromEntries([...u.searchParams].map(([k, v]) => [k, SECRET.test(k) ? "***" : v.slice(0, 120)]));
    const base = { src: "api", name, sid: req.headers.get("x-ml-sid")?.slice(0, 40) || undefined };
    const mw = Number(req.headers.get("x-ml-mw-ms")); // 미들웨어(Supabase 세션 확인) 시간. dur_ms 에는 들어 있지 않다
    const data: Record<string, unknown> = { method: req.method, ...(u.search && { query }), ...(mw >= 0 && req.headers.has("x-ml-mw-ms") && { mw_ms: mw }) };
    try {
      const res = await handler(req);
      if (!res.ok) data.error = await res.clone().json().then((j) => j?.error, () => undefined);
      appendEvents([{ ...base, kind: res.ok ? "op" : "error", dur_ms: Math.round(performance.now() - t0), ok: res.ok, data: { ...data, status: res.status } }]);
      return res;
    } catch (e) {
      appendEvents([{ ...base, kind: "error", dur_ms: Math.round(performance.now() - t0), ok: false, data: { ...data, error: String(e) } }]);
      throw e;
    }
  };
}
