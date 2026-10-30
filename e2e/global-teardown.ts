import fs from "node:fs";
import { admin, STATE, state } from "./helpers";

// 테스트 사용자 삭제(프로젝트·결과도 함께 지워진다)와 워커 종료
export default async function teardown() {
  if (!fs.existsSync(STATE)) return;
  const s = state();
  for (const u of s.users) await admin(`/auth/v1/admin/users/${u.id}`, { method: "DELETE" });
  if (s.workerPid) {
    try {
      process.kill(s.workerPid);
    } catch {
      // 이미 종료됨
    }
  }
  fs.rmSync(STATE);
}
