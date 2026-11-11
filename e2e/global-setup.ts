import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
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
  const { VENV_PYTHON } = await import("../scripts/python.mjs");
  // 워커 이름을 따로 준다: 시작할 때 '같은 이름이 받아 놓고 못 끝낸 계산'을 되살리는데(0017), 켜 둔 MASSLAB 의 계산을 건드리지 않게
  const worker = spawn(VENV_PYTHON, ["-X", "utf8", "-u", "worker.py"], { cwd: path.join(ROOT, "engine"), stdio: "ignore", detached: true,
    env: { ...process.env, MASSLAB_WORKER: `test-${os.hostname()}` } });
  worker.unref();
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify({ users, workerPid: worker.pid }));
}
