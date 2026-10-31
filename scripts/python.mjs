// 기기마다 달라야 하는 것(Python 가상환경, 런타임 폴더)의 위치. OneDrive 로 동기화되지 않는 기기 로컬에 둔다.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const win = process.platform === "win32";

export const DATA_DIR = process.env.MASSLAB_DATA
  ?? (win ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "masslab")
          : path.join(os.homedir(), ".local", "share", "masslab"));

export const VENV = process.env.MASSLAB_VENV ?? path.join(DATA_DIR, "venv");
export const VENV_PYTHON = path.join(VENV, win ? "Scripts/python.exe" : "bin/python");
export const ENGINE_DIR = path.resolve(import.meta.dirname, "..", "engine");

/** 가상환경을 만들 기본 Python(3.11 이상). MASSLAB_BASE_PYTHON 으로 지정할 수 있다. */
export function basePython() {
  const cands = [process.env.MASSLAB_BASE_PYTHON && [process.env.MASSLAB_BASE_PYTHON], ["py", "-3"], ["python3"], ["python3.13"], ["python3.12"], ["python3.11"], ["python"]].filter(Boolean);
  for (const [cmd, ...pre] of cands) {
    const r = spawnSync(cmd, [...pre, "-c", "import sys;print(sys.version_info >= (3, 11))"], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim() === "True") return [cmd, ...pre];
  }
  return null;
}
