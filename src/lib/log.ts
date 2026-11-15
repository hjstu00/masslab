// 브라우저 이벤트 로그: 사용자가 한 것(view·action), DB 쓰기(db), 화면에 보인 결과(outcome)를 모아 2초마다 /api/log 로 보낸다.
// 서버가 MASSLAB_LOG_DIR/YYYY-MM-DD_<기기>.jsonl 에 워커·API 기록과 함께 쓴다. 계획: 볼트 1. Raw/00_Claude Development/2026-11-06_MASSLAB 로깅 계획.md
type Kind = "view" | "action" | "op" | "outcome" | "error";
type Fields = { src?: "ui" | "db"; project?: string; run?: string; dur_ms?: number; ok?: boolean; data?: Record<string, unknown> };

const queue: object[] = [];
let sid = "", seq = 0;
const ss = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* 사생활 보호 모드 */ } } };

/** 탭마다 하나(새로고침해도 유지). 자동 테스트(navigator.webdriver)는 test- 로 시작해 실제 사용과 구분한다 */
export function sessionId() {
  if (!sid) {
    sid = ss.get("ml-sid") ?? "";
    seq = Number(ss.get("ml-seq") ?? 0);
    if (!sid) { sid = (navigator.webdriver ? "test-" : "") + Math.random().toString(36).slice(2, 10); ss.set("ml-sid", sid); }
  }
  return sid;
}

const make = (kind: Kind, name: string, f: Fields) => {
  const project = f.project ?? location.pathname.match(/\/(?:projects|viewer)\/([0-9a-f-]{36})/)?.[1];
  return { src: "ui", ...f, project, kind, name: name.slice(0, 80), sid: sessionId(), seq: ++seq, ts: Date.now() };
};
export function logEvent(kind: Kind, name: string, f: Fields = {}) {
  if (typeof window === "undefined") return;
  queue.push(make(kind, name, f));
  if (queue.length >= 50) flush();
}

// DB 읽기는 하나씩 남기면 너무 많아 표별 횟수·걸린 시간 합만 모아 보낸다(느리거나 실패한 읽기는 따로도 남는다)
let reads: Record<string, { n: number; ms: number }> = {};
// 탭 닫기·새로고침 직후에 끊긴 요청은 네트워크 오류가 아니다(로그 분석 7번: 오류 160건 중 148건)
let leavingAt = 0;

export function flush(beacon = false): Promise<unknown> | undefined {
  if (Object.keys(reads).length) {
    queue.push(make("op", "db.reads", { src: "db", project: undefined, data: { tables: reads } }));
    reads = {};
  }
  if (!queue.length) return Promise.resolve();
  ss.set("ml-seq", String(seq));
  const body = JSON.stringify(queue.splice(0));
  if (beacon && navigator.sendBeacon?.("/api/log", new Blob([body], { type: "application/json" }))) return;
  return origFetch("/api/log", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => { /* 로그 실패는 무시 */ });
}

const SECRET = /pass|token|secret|apikey|api_key|key$/i;
/** 값 요약: 숫자·참거짓·짧은 글자는 그대로, 목록은 개수, 객체는 {…}. 비밀처럼 보이는 키는 *** */
export function summarize(o: unknown): Record<string, unknown> | undefined {
  if (!o || typeof o !== "object" || Array.isArray(o)) return undefined;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k,
    SECRET.test(k) ? "***" : v === null || typeof v === "number" || typeof v === "boolean" ? v
      : typeof v === "string" ? v.slice(0, 80) : Array.isArray(v) ? `[${v.length}]` : "{…}"]));
}

let origFetch: typeof fetch = (...a) => fetch(...a);

/** Supabase 클라이언트의 fetch: REST 쓰기(insert·upsert·update·delete·rpc)와 실패·느린(1초 넘는) 읽기를 남긴다 */
export const dbFetch: typeof fetch = async (input, init) => {
  const t0 = performance.now();
  const req = input instanceof Request ? input : undefined;
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  let res: Response | undefined, err: unknown;
  try { res = await fetch(input, init); } catch (e) { err = e; }
  try {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = u.pathname.match(/\/rest\/v1\/(.+)$/)?.[1];
    const dur = Math.round(performance.now() - t0);
    if (path && method === "GET") {
      const r = (reads[path.split("?")[0]] ??= { n: 0, ms: 0 });
      r.n++; r.ms += dur;
    }
    if (path && (method !== "GET" || !res?.ok || dur > 1000)) {
      const rpc = path.startsWith("rpc/");
      const op = rpc ? "rpc" : method === "GET" ? "select" : method === "PATCH" ? "update" : method === "DELETE" ? "delete"
        : new Headers(init?.headers).get("prefer")?.includes("merge-duplicates") ? "upsert" : "insert";
      const table = rpc ? path.slice(4) : path;
      let body: unknown;
      try { body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined; } catch { /* 본문 없음 */ }
      const first = Array.isArray(body) ? body[0] : body;
      const eq = (k: string) => u.searchParams.get(k)?.replace(/^eq\./, "");
      const b = first as { project_id?: string; p_project?: string; p_settings?: unknown } | undefined;
      const project = eq("project_id") ?? (table === "projects" ? eq("id") : undefined) ?? b?.project_id ?? b?.p_project;
      const error = err ? String(err) : res && !res.ok ? await res.clone().json().then((j) => j?.message, () => undefined) : undefined;
      // 떠나며 끊긴 읽기는 오류가 아니다. 끊긴 쓰기는 반쯤 저장됐을 수 있어 오류로 남긴다
      const aborted = !!err && Date.now() - leavingAt < 3000;
      logEvent(res?.ok || (aborted && method === "GET") ? "op" : "error", `db.${op}`, { src: "db", project: project || undefined, dur_ms: dur,
        ok: aborted && method === "GET" ? undefined : !!res?.ok,
        data: { table, status: res?.status, ...(Array.isArray(body) && { rows: body.length }), fields: summarize(op === "rpc" ? (b?.p_settings ?? first) : first), error, ...(aborted && { aborted: true }) } });
    }
  } catch { /* 기록 실패로 DB 요청을 바꾸지 않는다 */ }
  if (err) throw err;
  return res!;
};

// 빈 글자("")도 다음 후보로 넘어가야 해서 || 를 쓴다(입력칸의 innerText 는 "")
const label = (el: Element) => (el.getAttribute("data-log") || el.getAttribute("aria-label")
  || ((el as HTMLInputElement).labels?.[0] as HTMLElement | undefined)?.innerText || (el as HTMLElement).innerText
  || el.getAttribute("name") || el.id || el.tagName).trim().replace(/\s+/g, " ").slice(0, 60);

/** 한 번만 설치: 클릭·값 변경·제출·오류·보이는 결과 감시, /api/ 요청에 세션 헤더 */
export function installLogger() {
  const w = window as unknown as { __mlLog?: boolean; __mlFlush?: () => unknown };
  if (w.__mlLog) return;
  w.__mlLog = true;
  w.__mlFlush = () => flush(); // 자동 테스트가 페이지를 닫기 전에 불러 기다린다(닫을 때 sendBeacon 이 마지막 묶음을 잃었다)
  const nativeFetch = window.fetch.bind(window);
  origFetch = nativeFetch;
  window.fetch = (input, init) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      const headers = new Headers(init?.headers);
      headers.set("x-ml-sid", sessionId());
      init = { ...init, headers };
    }
    return nativeFetch(input, init);
  };

  const opt = { capture: true, passive: true };
  document.addEventListener("click", (e) => {
    const el = (e.target as Element)?.closest?.("button,a,summary,canvas,[role=button],[role=tab],[role=menuitem],[role=option],[data-log]");
    if (!el) return;
    if (el.tagName === "CANVAS") { // 지도·3D: 어느 그림인지와 클릭 위치
      const box = el.getBoundingClientRect(), host = el.closest("[data-log],[aria-label]");
      logEvent("action", `canvas:${host ? label(host) : ""}`, { data: { x: Math.round((e as MouseEvent).clientX - box.left), y: Math.round((e as MouseEvent).clientY - box.top), w: Math.round(box.width), h: Math.round(box.height) } });
    } else logEvent("action", `click:${label(el)}`, { data: { tag: el.tagName.toLowerCase(), ...(el instanceof HTMLAnchorElement && { href: el.getAttribute("href") }) } });
  }, opt);
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement;
    if (!el?.tagName || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === "password") return;
    const value = el.type === "checkbox" || el.type === "radio" ? el.checked : el.type === "file" ? [...(el.files ?? [])].map((f) => f.name).join(", ") : el.value.slice(0, 80);
    logEvent("action", `change:${label(el)}`, { data: { value } });
  }, opt);
  document.addEventListener("submit", (e) => logEvent("action", `submit:${label(e.target as Element)}`), opt);
  window.addEventListener("error", (e) => logEvent("error", "ui.error", { ok: false, data: { message: e.message, at: `${e.filename}:${e.lineno}` } }));
  window.addEventListener("unhandledrejection", (e) => logEvent("error", "ui.rejection", { ok: false, data: { message: String(e.reason).slice(0, 300) } }));

  // 보이는 결과: data-log-show 를 단 요소와 role=alert·status 가 나타나거나 글이 바뀌면 그 글(또는 data-log-text)을 남긴다
  const seen = new WeakMap<Element, string>();
  let t: ReturnType<typeof setTimeout> | undefined;
  const scan = () => {
    for (const el of document.querySelectorAll("[data-log-show],[role=alert],[role=status]")) {
      if ((el as HTMLElement).checkVisibility?.() === false) continue;
      const text = (el.getAttribute("data-log-text") ?? (el as HTMLElement).innerText).trim().replace(/\s+/g, " ").slice(0, 300);
      if (!text || seen.get(el) === text) continue;
      seen.set(el, text);
      logEvent("outcome", el.getAttribute("data-log-show") ?? el.getAttribute("role")!, { data: { text } });
    }
  };
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 250); })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-log-text"] });
  scan();

  addEventListener("beforeunload", () => { leavingAt = Date.now(); });
  setInterval(flush, 2000);
  addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush(true));
}
