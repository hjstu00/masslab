// 엔진용 Python 가상환경 위치. OneDrive 로 동기화되면 기기마다 경로가 달라 깨지므로 기기 로컬에 둔다.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const win = process.platform === "win32";

export const VENV = process.env.MASSLAB_VENV
  ?? (win ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "masslab", "venv")
          : path.join(os.homedir(), ".local", "share", "masslab", "venv"));

export const VENV_PYTHON = path.join(VENV, win ? "Scripts/python.exe" : "bin/python");

export const ENGINE_DIR = path.resolve(import.meta.dirname, "..", "engine");

/** 가상환경을 만들 기본 Python(3.11 이상)을 찾는다. MASSLAB_BASE_PYTHON 으로 지정할 수 있다. */
export function basePython() {
  const cands = [process.env.MASSLAB_BASE_PYTHON && [process.env.MASSLAB_BASE_PYTHON], ["py", "-3"], ["python"], ["python3"]].filter(Boolean);
  for (const [cmd, ...pre] of cands) {
    const r = spawnSync(cmd, [...pre, "-c", "import sys;print(sys.version_info >= (3, 11))"], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim() === "True") return [cmd, ...pre];
  }
  return null;
}
