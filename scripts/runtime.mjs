// MASSLAB 실행기 (Windows·macOS 공통, Node 만 있으면 된다).
//
// 소스는 OneDrive 의 이 폴더에 두고, 기기·운영체제마다 달라야 하는 것(node_modules, .next, Python 가상환경)은
// 기기 로컬 '런타임' 폴더에 둔다. 실행할 때 소스를 런타임으로 맞추고, 실행 중 고친 파일도 바로 옮긴다.
//
//   node scripts/runtime.mjs start     웹 + 계산 워커 실행, 브라우저 열기 (Ctrl+C 또는 stop 으로 종료. 이미 떠 있으면 브라우저만 연다)
//   node scripts/runtime.mjs stop      start 로 띄운 웹 + 계산 워커 끄기 (창 없이 띄운 경우)
//   node scripts/runtime.mjs test      브라우저 자동 테스트
//   node scripts/runtime.mjs check     타입 검사 + lint + 엔진 검사
//   node scripts/runtime.mjs migrate   DB 마이그레이션 적용
//   node scripts/runtime.mjs where     런타임 위치 출력
//   node scripts/runtime.mjs replay [세션|프로젝트|run]   이벤트 로그를 한국어 타임라인으로 (인자 없으면 최근 세션 목록)
//   node scripts/runtime.mjs replay-run <run ID>          그 계산 입력으로 엔진을 다시 돌려 저장된 결과와 비교
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { basePython, DATA_DIR, VENV, VENV_PYTHON } from "./python.mjs";

const SRC = path.resolve(import.meta.dirname, "..");
const RT = process.env.MASSLAB_RUNTIME ?? path.join(DATA_DIR, "runtime");
// .next-prod: 평소 실행(build 모드)의 빌드 결과. 개발 서버(.next)·테스트 서버(.next-test, playwright.config.ts)와 따로 둬 서로 덮지 않는다
const DIST = ".next-prod";
const SKIP = new Set(["node_modules", ".next", DIST, ".next-test", ".git", "test-results", "playwright-report", "__pycache__", ".venv", ".DS_Store"]);
const win = process.platform === "win32";
const URL = "http://127.0.0.1:3000"; // 웹 서버(dev·start 모두 -H 127.0.0.1)는 이 PC(127.0.0.1)에만 열린다
const PID = path.join(DATA_DIR, "masslab.pid"); // 창 없이 띄운 실행기를 stop 으로 끄려고 남긴다

// 웹 서버(/api/evaluate)가 엔진을 바로 부를 때 쓰는 Python. 여기서 띄우는 웹·테스트 서버가 물려받는다
process.env.MASSLAB_PYTHON ??= VENV_PYTHON;
// 웹 서버가 파일을 저장할 때(디자인키트 업데이트) 쓰는 소스 폴더. 런타임에 쓰면 다음 동기화 때 지워진다
process.env.MASSLAB_SOURCE ??= SRC;

// 로그: 볼트의 '1. Raw/00_Claude Development/MASSLAB logs' (사용자 지정 2026-11-06). 소스를 볼트 밖에 두면 기기 로컬.
// 파일 이름에 기기 이름을 넣어 OneDrive 로 Mac·Windows 가 같은 파일을 건드리지 않게 한다
const VAULT_DEV = path.resolve(SRC, "..", "..", "..", "00_Claude Development");
process.env.MASSLAB_LOG_DIR ??= fs.existsSync(VAULT_DEV) ? path.join(VAULT_DEV, "MASSLAB logs") : path.join(DATA_DIR, "logs");
const LOG_DIR = process.env.MASSLAB_LOG_DIR;
const HOST = os.hostname();
const LOG_DAYS = 14;
const today = () => new Date().toLocaleDateString("sv"); // YYYY-MM-DD (현지 날짜)
function rtLog(line) {
  try {
    fs.appendFileSync(path.join(LOG_DIR, `${today()}_${HOST}_runtime.log`), `${new Date().toTimeString().slice(0, 8)} ${line.replace(/\x1b\[[0-9;]*m/g, "")}\n`);
  } catch { /* 폴더가 아직 없거나 OneDrive 잠김: 화면 출력은 그대로 나간다 */ }
}
const log = (m) => { console.log(`[masslab] ${m}`); rtLog(`[masslab] ${m}`); };
/** 자식 프로세스 출력을 화면과 runtime.log 에 같이 보낸다(창 없는 .vbs 실행에서도 남게) */
function tee(child, tag) {
  for (const [s, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]])
    readline.createInterface({ input: s }).on("line", (l) => { out.write(l + "\n"); rtLog(`[${tag}] ${l}`); });
}
/** 이 기기의 로그 중 LOG_DAYS 일 지난 것만 지운다(다른 기기 파일은 그 기기가 지운다) */
function pruneLogs() {
  const cut = new Date(Date.now() - LOG_DAYS * 864e5).toLocaleDateString("sv");
  for (const f of fs.readdirSync(LOG_DIR))
    if (/^\d{4}-\d{2}-\d{2}_/.test(f) && f.slice(0, 10) < cut && f.slice(11).startsWith(HOST)) fs.rmSync(path.join(LOG_DIR, f), { force: true });
}
function run(cmd, args, cwd, { allowFail = false, env } = {}) {
  // Windows 에서 npm·npx 는 .cmd 라 셸이 필요하다
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: win && /^(npm|npx)$/.test(cmd), windowsHide: true, env });
  if (r.status !== 0 && !allowFail) throw new Error(`실패: ${cmd} ${args.join(" ")}`);
  return r.status ?? 1;
}
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** SRC → RT 동기화. 바뀐 파일만 복사하고, 소스에서 지운 파일은 런타임에서도 지운다. 바뀐 개수를 돌려준다. */
function mirror(src = SRC, dst = RT) {
  fs.mkdirSync(dst, { recursive: true });
  let n = 0;
  const keep = new Set();
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    keep.add(e.name);
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) {
      n += mirror(s, d);
    } else if (e.isFile()) {
      const ss = fs.statSync(s);
      const ds = fs.existsSync(d) ? fs.statSync(d) : null;
      if (!ds || ds.size !== ss.size || Math.abs(ds.mtimeMs - ss.mtimeMs) > 1) {
        fs.copyFileSync(s, d);
        fs.utimesSync(d, ss.atime, ss.mtime);
        n++;
      }
    }
  }
  for (const e of fs.readdirSync(dst, { withFileTypes: true })) {
    if (SKIP.has(e.name) || keep.has(e.name)) continue;
    fs.rmSync(path.join(dst, e.name), { recursive: true, force: true });
    n++;
  }
  return n;
}

/** package-lock.json 이 바뀌었을 때만 npm ci */
function installNode() {
  const mark = path.join(RT, "node_modules", ".masslab-lock");
  const hash = sha(path.join(RT, "package-lock.json"));
  if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === hash) return;
  log("패키지 설치 (npm ci) — 처음이나 패키지가 바뀌었을 때만");
  run("npm", ["ci"], RT);
  fs.writeFileSync(mark, hash);
}

/** 가상환경이 없으면 만들고, requirements.txt 가 바뀌었을 때만 pip install */
function installPython() {
  if (!fs.existsSync(VENV_PYTHON)) {
    const py = basePython();
    if (!py) throw new Error("Python 3.11 이상을 찾지 못했습니다. 설치하거나 MASSLAB_BASE_PYTHON 에 경로를 지정하세요.");
    log(`엔진 가상환경 만들기: ${VENV}`);
    run(py[0], [...py.slice(1), "-m", "venv", VENV]);
  }
  const req = path.join(RT, "engine", "requirements.txt");
  const mark = path.join(VENV, ".masslab-req");
  const hash = sha(req);
  if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === hash) return;
  log("엔진 패키지 설치");
  run(VENV_PYTHON, ["-m", "pip", "install", "-q", "-r", req]);
  fs.writeFileSync(mark, hash);
}

/** 개인용 자동 로그인에 쓸 소유자 계정. 없으면 Supabase 에 만들고 비밀번호를 소스의 .env.local 에 적는다. */
async function ensureOwner() {
  const f = path.join(SRC, ".env.local");
  const text = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const get = (k) => text.match(new RegExp(`^\\s*${k}\\s*=\\s*(\\S+)`, "m"))?.[1];
  if (get("MASSLAB_OWNER_EMAIL") && get("MASSLAB_OWNER_PASSWORD")) return;
  const url = get("NEXT_PUBLIC_SUPABASE_URL")?.replace(/\/$/, ""), key = get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return; // checkEnv 가 알려 준다
  const email = "masslab-owner@example.com";
  const password = crypto.randomBytes(24).toString("base64url");
  const api = (p, method, body) => fetch(`${url}/auth/v1/admin${p}`, { method, headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  let r = await api("/users", "POST", { email, password, email_confirm: true });
  if (r.status === 422) { // 이미 있으면 비밀번호만 새로 정한다
    const users = (await (await api("/users?per_page=1000", "GET")).json()).users ?? [];
    const u = users.find((x) => x.email === email);
    if (!u) throw new Error("소유자 계정을 찾지 못했습니다.");
    r = await api(`/users/${u.id}`, "PUT", { password });
  }
  if (!r.ok) throw new Error(`소유자 계정 준비 실패: ${r.status}`);
  const sep = !text || text.endsWith("\n") ? "" : "\n";
  fs.appendFileSync(f, `${sep}MASSLAB_OWNER_EMAIL=${email}\nMASSLAB_OWNER_PASSWORD=${password}\n`);
  log("개인용 소유자 계정을 만들었습니다(로그인 없이 자동 사용)");
}

function checkEnv() {
  const need = ["VWORLD_API_KEY", "VWORLD_DOMAIN", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_PASSWORD", "MASSLAB_OWNER_EMAIL", "MASSLAB_OWNER_PASSWORD"];
  const f = path.join(RT, ".env.local");
  const text = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const missing = need.filter((k) => !new RegExp(`^\\s*${k}\\s*=\\s*\\S`, "m").test(text));
  if (missing.length) throw new Error(`.env.local 에 없는 값: ${missing.join(", ")} (.env.example 참고)`);
}

async function prepare({ node = true, python = true } = {}) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  pruneLogs();
  // 워커가 계산 기록에 함께 남긴다. git 이 없으면 unknown
  process.env.MASSLAB_VERSION ??= spawnSync("git", ["describe", "--always", "--dirty"], { cwd: SRC, encoding: "utf8", windowsHide: true }).stdout?.trim() || "unknown";
  await ensureOwner();
  log(`소스: ${SRC}`);
  log(`런타임: ${RT}`);
  log(`로그: ${LOG_DIR} (버전 ${process.env.MASSLAB_VERSION})`);
  log(`동기화: 파일 ${mirror()}개 갱신`);
  checkEnv();
  if (node) installNode();
  if (python) installPython();
}

/** 소스 폴더를 지켜보다가 바뀌면 런타임으로 옮긴다(개발 서버가 바로 반영). */
function watch() {
  let t;
  return fs.watch(SRC, { recursive: true }, (_, rel) => {
    if (!rel || String(rel).split(/[\\/]/).some((p) => SKIP.has(p))) return;
    clearTimeout(t);
    t = setTimeout(() => {
      try {
        const n = mirror();
        if (n) log(`변경 반영: ${n}개`);
      } catch (e) {
        log(`동기화 실패(다시 시도함): ${e.message}`);
      }
    }, 300);
  });
}

function killTree(p) {
  if (!p || p.exitCode !== null) return;
  if (win) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
  else p.kill("SIGTERM");
}

function openBrowser() {
  const cmd = win ? ["cmd", ["/c", "start", "", URL]] : process.platform === "darwin" ? ["open", [URL]] : ["xdg-open", [URL]];
  spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true, windowsHide: true }).unref();
}

// 빌드에 들어가는 파일(엔진·테스트·디자인키트·scripts·문서 빼고)의 크기·수정 시각 지문. mirror 가 수정 시각을 그대로 옮긴다
const NOT_BUILT = new Set(["engine", "e2e", "designkit", "scripts"]);
function stamp(dir = RT, rel = "") {
  const h = crypto.createHash("sha256");
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (SKIP.has(e.name) || (!rel && NOT_BUILT.has(e.name)) || e.name.endsWith(".md")) continue;
    const r = `${rel}/${e.name}`, f = path.join(dir, e.name);
    if (e.isDirectory()) h.update(`${r}:${stamp(f, r)}\n`);
    else if (e.isFile()) { const s = fs.statSync(f); h.update(`${r}:${s.size}:${Math.round(s.mtimeMs)}\n`); }
  }
  return h.digest("hex");
}
const PROD_ENV = { ...process.env, MASSLAB_DIST: DIST };
/** 평소 실행용 빌드(로그 분석 8: 개발 모드는 화면을 처음 열 때마다 1~6초 컴파일). 소스가 바뀌었을 때만 다시 만든다. 실패하면 false */
function build() {
  const mark = path.join(RT, DIST, "masslab-stamp"), s = stamp();
  if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === s) return true;
  log("화면 빌드 중(소스가 바뀐 뒤 처음 한 번, 1~2분 걸림)");
  if (run("npm", ["run", "build"], RT, { allowFail: true, env: PROD_ENV }) !== 0) return false;
  fs.writeFileSync(mark, s);
  return true;
}

// 5초 제한: 3000 을 쓰는 다른 프로그램이 HTTP 로 답하지 않으면 fetch 가 끝나지 않아 실행기가 여기서 멈췄다
const up = async () => { try { return (await fetch(`${URL}/login`, { signal: AbortSignal.timeout(5000) })).ok; } catch { return false; } };

/** PID 파일의 번호가 지금도 MASSLAB 실행기이면 그 번호, 아니면 0.
 *  PC 를 끄거나 작업 관리자로 끄면 PID 파일이 남고 운영체제는 그 번호를 다른 프로그램에 다시 준다. 그래서 명령줄(runtime.mjs)까지 본다 */
function runningPid() {
  const pid = fs.existsSync(PID) ? Number(fs.readFileSync(PID, "utf8")) : 0;
  if (!pid || pid === process.pid) return 0;
  const r = win
    ? spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`], { encoding: "utf8", windowsHide: true })
    : spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  return /runtime\.mjs/.test(r.stdout ?? "") ? pid : 0;
}

/** 3000 포트가 비어 있는지. 다른 프로그램이 쓰고 있으면 웹 서버가 뜨자마자 꺼진다 */
const portFree = () => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", () => resolve(false));
  s.listen(3000, "127.0.0.1", () => s.close(() => resolve(true)));
});

async function start() {
  if (await up()) { // 이미 떠 있으면(실행기를 두 번 누름) 브라우저만 연다
    log(`이미 실행 중: ${URL}`);
    openBrowser();
    return;
  }
  const other = runningPid();
  if (other) { // 설치·빌드 중에 또 누름: 하나 더 띄우지 않고, 먼저 띄운 쪽이 준비되거나 꺼질 때까지 기다린다(브라우저는 그쪽이 연다)
    log("이미 시작하는 중입니다(설치·빌드가 끝나면 브라우저가 열립니다)");
    while (!(await up()) && runningPid() === other) await new Promise((r) => setTimeout(r, 2000));
    return;
  }
  if (!(await portFree())) throw new Error("3000 포트를 다른 프로그램이 쓰고 있습니다. 그 프로그램을 끄고 다시 실행하세요.");
  // 설치·빌드하는 동안에도 stop 으로 끌 수 있게 먼저 남긴다
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PID, String(process.pid));
  let dev = process.argv[3] === "dev";
  try {
    await prepare();
    // 기본은 build 모드. 'start dev' 는 개발 서버(소스를 고치면 바로 반영). 빌드가 실패해도 개발 서버로 띄운다
    if (!dev && !build()) { log("빌드 실패: 개발 모드로 띄웁니다"); dev = true; }
  } catch (e) {
    fs.rmSync(PID, { force: true });
    throw e;
  }
  const pipe = ["ignore", "pipe", "pipe"];
  const web = spawn(win ? "npm.cmd" : "npm", ["run", dev ? "dev" : "start", "--", "-p", "3000"], { cwd: RT, stdio: pipe, shell: win, windowsHide: true, env: dev ? process.env : PROD_ENV });
  tee(web, "web");
  let stopping = false, worker, quick = 0;
  // 계산 워커가 꺼지면 다시 띄운다. 안 그러면 화면은 '분석 중'인 채로 계산이 큐에 쌓인다.
  // 10초도 못 버티고 5번 연달아 꺼지면(설치가 깨짐 등) 그만둔다
  const startWorker = () => {
    const t0 = Date.now();
    worker = spawn(VENV_PYTHON, ["-X", "utf8", "-u", "worker.py"], { cwd: path.join(RT, "engine"), stdio: pipe, windowsHide: true });
    tee(worker, "worker");
    worker.on("exit", (code) => {
      if (stopping) return;
      quick = Date.now() - t0 < 10_000 ? quick + 1 : 0;
      if (quick >= 5) { log(`계산 워커가 계속 꺼집니다(코드 ${code}). 다시 띄우지 않습니다. 계산이 되지 않으니 위 기록을 확인하세요`); return; }
      log(`계산 워커가 꺼졌습니다(코드 ${code}). 3초 뒤 다시 띄웁니다`);
      setTimeout(() => stopping || startWorker(), 3000);
    });
  };
  startWorker();
  const watcher = dev ? watch() : null; // build 모드는 다음 실행 때 동기화·빌드한다
  const stop = (code = 0) => {
    stopping = true;
    fs.rmSync(PID, { force: true });
    watcher?.close();
    killTree(worker);
    killTree(web);
    process.exit(code);
  };
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
  // 끄라고 하지 않았는데 웹 서버가 꺼지면 실패(코드 1)로 끝낸다: 창 없는 실행기가 안내 창을 띄운다
  web.on("exit", (code) => {
    if (!stopping) log(`웹 서버가 꺼졌습니다(코드 ${code}). MASSLAB 을 끝냅니다`);
    stop(stopping ? 0 : 1);
  });
  for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
  if (!(await up())) {
    log("화면이 2분 안에 응답하지 않았습니다. MASSLAB 을 끝냅니다(위 [web] 기록 확인)");
    stop(1);
  }
  log(`준비됨: ${URL}  (끝내려면 Ctrl+C, 창 없이 띄웠으면 MASSLAB 종료)`);
  if (!process.env.MASSLAB_NO_BROWSER) openBrowser(); // 점검할 때는 브라우저를 열지 않는다
}

const cmd = process.argv[2] ?? "start";
try {
  if (cmd === "start") await start();
  else if (cmd === "test") { await prepare(); process.exit(run("npx", ["playwright", "test", ...process.argv.slice(3)], RT, { allowFail: true })); }
  else if (cmd === "check") {
    await prepare();
    fs.rmSync(path.join(RT, ".next", "types"), { recursive: true, force: true }); // 지운 화면을 가리키는 오래된 타입 캐시 제거
    const codes = [run("npx", ["tsc", "--noEmit"], RT, { allowFail: true }), run("npm", ["run", "lint"], RT, { allowFail: true }),
      run(VENV_PYTHON, ["-X", "utf8", "test_engine.py"], path.join(RT, "engine"), { allowFail: true })];
    process.exit(codes.some((c) => c !== 0) ? 1 : 0);
  }
  else if (cmd === "migrate") { await prepare({ node: false }); run(VENV_PYTHON, ["-X", "utf8", "migrate.py"], path.join(RT, "engine")); }
  else if (cmd === "test-rls") { await prepare({ node: false }); run(VENV_PYTHON, ["-X", "utf8", "test_rls.py"], path.join(RT, "engine")); }
  else if (cmd === "sync") { await prepare(); }
  else if (cmd === "stop") {
    // 번호만 믿지 않고 그 프로세스가 실행기인지 본다(runningPid). 설치·빌드 중이어도 끌 수 있다
    const pid = runningPid();
    if (!pid) { fs.rmSync(PID, { force: true }); log("실행 중인 MASSLAB 이 없습니다"); process.exit(3); }
    fs.writeFileSync(path.join(DATA_DIR, "masslab.stop"), ""); // 창 없는 실행기(.vbs)가 '실패'가 아니라 '끔'으로 알게 한다
    if (win) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else try { process.kill(pid, "SIGTERM"); } catch { /* 이미 꺼짐 */ }
    fs.rmSync(PID, { force: true });
    log("MASSLAB 을 껐습니다");
  }
  else if (cmd === "replay") { // 동기화·설치 없이 로그만 읽는다
    const { replay } = await import("./replay.mjs");
    console.log(replay(LOG_DIR, process.argv[3]).join("\n"));
  }
  else if (cmd === "replay-ui") { // 세션의 화면 조작을 테스트 계정으로 다시 하고 보인 결과를 비교(M2-44). 같으면 0
    const key = process.argv[3];
    if (!key) throw new Error("세션을 주세요: node scripts/runtime.mjs replay-ui <세션> (목록은 replay)");
    await prepare();
    const { uiSteps, compareOutcomes } = await import("./replay.mjs");
    const steps = uiSteps(LOG_DIR, key);
    if (!steps.length) throw new Error(`'${key}' 세션에서 다시 할 조작을 찾지 못했습니다(로그인 화면 다음 기록이 없음)`);
    const file = path.join(DATA_DIR, "replay", `${key}.json`), out = file.replace(/\.json$/, ".out.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.rmSync(out, { force: true });
    fs.writeFileSync(file, JSON.stringify({ sid: key, steps }));
    log(`조작 ${steps.length}개를 다시 합니다`);
    const code = run("npx", ["playwright", "test", "e2e/replay.spec.ts", "--reporter=line"], RT, { allowFail: true, env: { ...process.env, MASSLAB_REPLAY: file } });
    const r = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
    const c = compareOutcomes(LOG_DIR, key, r.sid);
    console.log([...(r.failed ?? []).map((f) => `못 한 조작: ${f}`), ...c.lines, r.sid ? `다시 한 타임라인: node scripts/runtime.mjs replay ${r.sid}` : ""].join("\n"));
    process.exit(code === 0 && c.same && !r.failed?.length ? 0 : 1);
  }
  else if (cmd === "replay-run") {
    await prepare({ node: false });
    process.exit(run(VENV_PYTHON, ["-X", "utf8", "replay_run.py", ...process.argv.slice(3)], path.join(RT, "engine"), { allowFail: true }));
  }
  else if (cmd === "where") { console.log(`소스   ${SRC}\n런타임 ${RT}\n가상환경 ${VENV}`); }
  else { console.error(`모르는 명령: ${cmd}`); process.exit(2); }
} catch (e) {
  console.error(`[masslab] ${e.message}`);
  rtLog(`[masslab] 실패(${cmd}): ${e.message}`); // 볼트 로그에도 남긴다: 창 없는 실행은 화면 출력이 기기 로컬 masslab.log 에만 있다
  process.exit(1);
}
