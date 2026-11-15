// 이벤트 로그를 한국어 타임라인으로 다시 보기 (계획: 볼트 1. Raw/00_Claude Development/2026-11-06_MASSLAB 로깅 계획.md 6절)
//
//   node scripts/runtime.mjs replay <세션|프로젝트 ID|run ID>   이 묶음의 이벤트를 시간 순서대로
//   node scripts/runtime.mjs replay                            최근 세션 목록
//   node scripts/runtime.mjs replay-ui <세션>                  그 세션의 화면 조작을 테스트 계정으로 다시 해 보고, 보인 결과를 비교(M2-44)
//
// 세션(sid)을 주면 그 탭의 화면·DB·API 기록에, 그 탭이 다룬 프로젝트의 워커 기록을 더한다.
// 로그 폴더의 모든 날짜·기기 파일(.jsonl)을 읽는다. MASSLAB_LOG_DIR 는 runtime.mjs 가 정한다.
import fs from "node:fs";
import path from "node:path";

const short = (s) => String(s ?? "").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => u.slice(0, 8));
const kv = (o) => Object.entries(o ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}=${v}`).join(" ");
const ms = (e) => (e.dur_ms != null ? ` ${e.dur_ms}ms` : "");

export function readEvents(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort())
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n"))
      if (line.trim()) try { out.push(JSON.parse(line)); } catch { /* 쓰다 만 줄 */ }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : (a.seq ?? 0) - (b.seq ?? 0)));
}

/** 키(세션·프로젝트·run)에 속한 이벤트. 세션이면 그 세션이 다룬 프로젝트의 워커 기록도 넣는다 */
export function select(events, key) {
  // 프로젝트·run 은 화면에 줄여 보인 앞 8자로도 찾는다
  const id = (v) => !!v && (v === key || (key.length >= 8 && v.startsWith(key)));
  const projects = new Set(events.filter((e) => e.sid === key && e.project).map((e) => e.project));
  const runs = new Set(events.filter((e) => id(e.run)).map((e) => e.project));
  return events.filter((e) => e.sid === key || id(e.project) || id(e.run) || (e.src === "worker" && (projects.has(e.project) || runs.has(e.project))));
}

/** 이벤트 하나 → 한 줄 */
export function line(e) {
  const d = e.data ?? {}, t = e.ts.slice(11, 23);
  const tag = { ui: "화면", db: "DB  ", api: "API ", worker: "워커" }[e.src] ?? e.src;
  const err = e.kind === "error" || e.ok === false ? " ✗" : "";
  let text;
  if (e.name === "view.enter") text = `이동 ${short(d.path)}`;
  else if (e.name.startsWith("click:")) text = `클릭 '${e.name.slice(6)}'${d.href ? ` → ${short(d.href)}` : ""}`;
  else if (e.name.startsWith("change:")) text = `값 '${e.name.slice(7)}' = ${JSON.stringify(d.value)}`;
  else if (e.name.startsWith("submit:")) text = `제출 '${e.name.slice(7, 40)}'`;
  else if (e.name === "map.click") text = `지도 클릭 경위도 (${d.lon}, ${d.lat})`;
  else if (e.name === "map.view") text = `지도 보기 중심 (${d.lon}, ${d.lat}) 축척 ${d.zoom}`;
  else if (e.name.startsWith("canvas:")) text = `${e.name.includes("지도") ? "지도" : "그림"} 클릭 (${d.x}, ${d.y}) / ${d.w}×${d.h}`;
  else if (e.kind === "outcome") text = `[보임] ${{ status: "상태", results: "결과 목록", law: "법규 검토", banner: "안내", alert: "경고" }[e.name] ?? e.name}: ${d.text}`;
  else if (e.src === "db") text = `${d.table} ${e.name.slice(3)} ${d.aborted ? "(떠나며 끊김) " : ""}${d.status ?? ""}${ms(e)}${d.rows ? ` ${d.rows}행` : ""} ${kv(d.fields)}${d.error ? ` 오류: ${d.error}` : ""}`;
  else if (e.src === "api") text = `${d.method} ${e.name} ${d.status ?? ""}${ms(e)}${d.mw_ms != null ? ` (+세션 확인 ${d.mw_ms}ms)` : ""} ${kv(d.query)}${d.error ? ` 오류: ${d.error}` : ""}`;
  else if (e.name === "run.claim") text = `계산 받음 run ${e.run}`;
  else if (e.name === "db.reads") text = `읽기 ${Object.entries(d.tables ?? {}).map(([t, v]) => `${t} ${v.n}번 ${Math.round(v.ms / v.n)}ms`).join(", ")}`;
  else if (e.name === "run.finish") text = `계산 끝 ${d.status} ${d.results}안 ${(e.dur_ms / 1000).toFixed(1)}초 엔진 ${d.engine}${d.error ? ` 사유: ${d.error}` : ""}${d.trace ? `\n${d.trace}` : ""}`;
  else if (e.name === "worker.start") text = `워커 시작 엔진 ${d.engine} 버전 ${d.version}`;
  else text = `${e.name} ${JSON.stringify(d)}`;
  return `${t}  [${tag}]${err} ${short(text).trim()}`;
}

/** 최근 세션 목록: 시작 시각, 세션, 이벤트 수, 마지막 화면 */
function sessions(events) {
  const by = new Map();
  for (const e of events) if (e.sid && e.src === "ui") (by.get(e.sid) ?? by.set(e.sid, []).get(e.sid)).push(e);
  return [...by].map(([sid, es]) => `${es[0].ts.slice(0, 19).replace("T", " ")}  ${sid.padEnd(14)} ${String(es.length).padStart(4)}개  ${short(es.filter((e) => e.name === "view.enter").at(-1)?.data?.path ?? "")}`).slice(-20);
}

export function replay(dir, key) {
  const events = readEvents(dir);
  if (!key) return ["최근 세션 (자동 테스트는 test-…):", ...sessions(events), "", "자세히: node scripts/runtime.mjs replay <세션|프로젝트 ID|run ID>"];
  const mine = select(events, key);
  if (!mine.length) return [`'${key}' 에 해당하는 기록이 없습니다 (${dir})`];
  const out = [];
  let day = "";
  for (const e of mine) {
    if (e.ts.slice(0, 10) !== day) out.push(`── ${(day = e.ts.slice(0, 10))}`);
    out.push(line(e));
  }
  return out;
}

// ---------- 다시 따라 하기(replay-ui, M2-44) ----------
// 로그인 화면 다음부터: 로그인은 테스트 계정으로 따로 한다(비밀번호는 기록하지 않음)
function fromStart(events, sid) {
  const ui = events.filter((e) => e.sid === sid && e.src === "ui");
  const i = ui.findIndex((e) => e.name === "view.enter" && !String(e.data?.path ?? "").startsWith("/login"));
  return i < 0 ? [] : ui.slice(i);
}
/** 다시 할 조작: 화면 이동·지도 보기·클릭·값 변경. gap = 앞 조작과의 간격(ms) */
export function uiSteps(dir, sid) {
  const keep = fromStart(readEvents(dir), sid).filter((e) => e.kind === "action" || e.name === "view.enter" || e.name === "map.view");
  return keep.map((e, i) => ({ name: e.name, data: e.data ?? {}, gap: i ? Date.parse(e.ts) - Date.parse(keep[i - 1].ts) : 0 }));
}
// 걸린 시간·시각처럼 매번 다른 숫자는 비교에서 뺀다
const norm = (s) => String(s).replace(/\d+(\.\d+)?\s*(ms|초|분)/g, "N$2").replace(/\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}(:\d{2})?/g, "T");
/** 원래 세션과 다시 한 세션에서 보인 결과(outcome) 비교. 원래만 있던 것이 없으면 same */
export function compareOutcomes(dir, orig, again) {
  const ev = readEvents(dir);
  const texts = (sid) => fromStart(ev, sid).filter((e) => e.kind === "outcome").map((e) => `[${e.name}] ${e.data?.text ?? ""}`);
  const a = texts(orig), b = again ? texts(again) : [];
  const left = [...b.map(norm)];
  const missing = a.filter((s) => { const i = left.indexOf(norm(s)); if (i < 0) return true; left.splice(i, 1); return false; });
  const extra = b.filter((s) => { const i = left.indexOf(norm(s)); if (i < 0) return false; left.splice(i, 1); return true; });
  return { same: !!again && !missing.length, lines: [
    `보인 결과: 원래 ${a.length}개, 다시 ${b.length}개${again ? ` (다시 한 세션 ${again})` : " (다시 한 세션을 찾지 못함)"}`,
    ...missing.map((s) => `  원래만  ${s}`), ...extra.map((s) => `  다시만  ${s}`),
    missing.length || extra.length ? "" : "  모두 같음",
  ] };
}
