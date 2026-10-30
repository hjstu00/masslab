import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { admin, ROOT, STATE, type User } from "./helpers";

// 확인된 테스트 사용자 2명을 만들고 계산 워커를 띄운다. 정리는 global-teardown.
export default async function setup() {
  const users: User[] = [];
  for (let i = 0; i < 2; i++) {
    const email = `e2e-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const password = `E2e-${crypto.randomUUID().slice(0, 12)}`;
    const r = await admin("/auth/v1/admin/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
    if (r.status !== 200) throw new Error(`테스트 사용자 생성 실패 ${r.status}`);
    users.push({ id: r.body.id, email, password });
  }
  const py = path.join(ROOT, "engine", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const worker = spawn(py, ["-X", "utf8", "-u", "worker.py"], { cwd: path.join(ROOT, "engine"), stdio: "ignore", detached: true });
  worker.unref();
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify({ users, workerPid: worker.pid }));
}
