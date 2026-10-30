// 새 기기에서 한 번 실행: npm run setup
// 1) node_modules 가 없으면 npm install  2) 기기 로컬에 엔진 가상환경 만들고 패키지 설치  3) .env.local 키 이름 확인
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { basePython, ENGINE_DIR, VENV, VENV_PYTHON } from "./python.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" && cmd === "npm", ...opts });
  if (r.status !== 0) throw new Error(`실패: ${cmd} ${args.join(" ")}`);
};

if (!fs.existsSync(path.join(ROOT, "node_modules")) || process.argv.includes("--npm")) {
  console.log("▶ npm install");
  run("npm", ["install"], { cwd: ROOT });
}

if (!fs.existsSync(VENV_PYTHON)) {
  const py = basePython();
  if (!py) throw new Error("Python 3.11 이상을 찾지 못했습니다. 설치하거나 MASSLAB_BASE_PYTHON 에 경로를 지정하세요.");
  console.log(`▶ 가상환경 만들기: ${VENV}`);
  run(py[0], [...py.slice(1), "-m", "venv", VENV]);
}
console.log("▶ 엔진 패키지 설치");
run(VENV_PYTHON, ["-m", "pip", "install", "-q", "-r", path.join(ENGINE_DIR, "requirements.txt")]);

const envFile = path.join(ROOT, ".env.local");
const need = ["VWORLD_API_KEY", "VWORLD_DOMAIN", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_PASSWORD"];
const have = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
const missing = need.filter((k) => !new RegExp(`^\\s*${k}\\s*=\\s*\\S`, "m").test(have));
console.log(missing.length ? `⚠ .env.local 에 없는 값: ${missing.join(", ")} (.env.example 참고)` : "✓ .env.local 키 확인");

console.log("\n준비 완료. 창 두 개에서:\n  npm run dev      # 웹 http://localhost:3000\n  npm run worker   # 계산 워커");
