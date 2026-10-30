// 엔진 폴더의 Python 스크립트를 기기 로컬 가상환경으로 실행한다.
//   node scripts/py.mjs worker.py [인자...]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { ENGINE_DIR, VENV_PYTHON } from "./python.mjs";

if (!fs.existsSync(VENV_PYTHON)) {
  console.error("엔진 가상환경이 없습니다. 먼저 npm run setup 을 실행하세요.");
  process.exit(1);
}
const r = spawnSync(VENV_PYTHON, ["-X", "utf8", "-u", ...process.argv.slice(2)], { cwd: ENGINE_DIR, stdio: "inherit" });
process.exit(r.status ?? 1);
